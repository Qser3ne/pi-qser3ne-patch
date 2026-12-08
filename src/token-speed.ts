/**
 * pi-token-speed: 仅在 TUI 下显示当前 token 生成速度。
 *
 * - 通过 ctx.ui.setStatus("token-speed", ...) 写入 footer 扩展状态区
 *   (由 Pi 原版 footer 渲染,不接管布局)。
 * - 仅显示最近 10 分钟内已完成消息的加权平均速度与最近 5 次 TTFT:
 *   🚀 63.7 tok/s · 5.5s；无样本时隐藏对应项，不显示瞬时/单消息速度。
 * - 首个 text / thinking / toolcall delta 即发布首 token 延迟均值。
 * - 消息结束:优先使用 usage.output,否则按 delta 估算 token;
 *   首尾 delta 间隔过短(代理缓冲)的消息不进入速度统计。
 * - 按单条 assistant 消息统计,天然不含工具执行时间。
 * - 非 TUI 模式(print / json / rpc)完全不工作。
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const STATUS_KEY = "token-speed";
const RENDER_INTERVAL_MS = 250; // 渲染定时器间隔
const MIN_ELAPSED_MS = 300; // 低于该时长不显示,避免首个 delta 速度爆表
const LONG_WINDOW_MS = 10 * 60 * 1000; // 长窗口:最近 10 分钟
const TTFT_SAMPLES = 5; // TTFT 取最近 N 次请求的平均值

/** 粗略估算 token:CJK 字符约 1 token/字,其余约 4 字符/token。 */
export function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (
      (c >= 0x4e00 && c <= 0x9fff) ||
      (c >= 0x3400 && c <= 0x4dbf) ||
      (c >= 0x3040 && c <= 0x30ff) ||
      (c >= 0xac00 && c <= 0xd7af) ||
      (c >= 0xff00 && c <= 0xffef) ||
      (c >= 0x3000 && c <= 0x303f)
    ) {
      cjk++;
    } else {
      other++;
    }
  }
  return cjk + other / 4;
}

export function fmt(speed: number): string {
  return speed >= 100 ? speed.toFixed(0) : speed.toFixed(1);
}

export function fmtMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export default function tokenSpeedExtension(pi: ExtensionAPI): void {
  let firstTokenAt = 0;
  let lastTokenAt = 0;
  let estimated = 0; // 当前消息累计估算 token
  let active = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastShown: string | undefined;
  // TTFT:请求发出 -> 首个 delta。pendingRequestAt 跨 reset 保留(请求事件可能先于 message_start)
  let pendingRequestAt = 0;
  let ttftBase = 0;
  // 最近 TTFT_SAMPLES 次请求的 TTFT(跨 reset 保留)
  let ttftHistory: number[] = [];
  // 已完成消息记录(跨消息保留,reset 不清空):用于长窗口
  let records: Array<{ end: number; tokens: number; ms: number }> = [];

  const isTui = (ctx: ExtensionContext) => ctx.mode === "tui" && ctx.hasUI;

  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };

  const reset = () => {
    stopTimer();
    firstTokenAt = 0;
    lastTokenAt = 0;
    ttftBase = 0;
    estimated = 0;
    active = false;
    // Keep the published value until show() clears or replaces the UI status.
  };

  const show = (ctx: ExtensionContext, text: string | undefined) => {
    if (text === lastShown) return;
    lastShown = text;
    try {
      ctx.ui.setStatus(STATUS_KEY, text);
    } catch {
      // UI 已销毁时忽略
    }
  };

  const ttftSuffix = (ctx: ExtensionContext): string => {
    if (ttftHistory.length === 0) return "";
    const avg = ttftHistory.reduce((a, b) => a + b, 0) / ttftHistory.length;
    return ctx.ui.theme.fg("dim", fmtMs(avg));
  };

  /** 长窗口内已完成消息的 tokens / 生成时长(不含空闲与工具时间);无记录返回空串。 */
  const longSuffix = (ctx: ExtensionContext, now: number): string => {
    records = records.filter((r) => r.end >= now - LONG_WINDOW_MS);
    let tokens = 0;
    let ms = 0;
    for (const r of records) {
      tokens += r.tokens;
      ms += r.ms;
    }
    if (ms <= 0) return "";
    return ctx.ui.theme.fg("dim", `🚀 ${fmt((tokens / ms) * 1000)} tok/s`);
  };

  const render = (ctx: ExtensionContext) => {
    const parts = [longSuffix(ctx, Date.now()), ttftSuffix(ctx)].filter(Boolean);
    show(ctx, parts.join(ctx.ui.theme.fg("dim", " · ")) || undefined);
  };

  pi.on("session_start", async (_event, ctx) => {
    if (!isTui(ctx)) return;
    records = [];
    ttftHistory = [];
    pendingRequestAt = 0;
    reset();
    show(ctx, undefined);
  });

  pi.on("message_start", async (event, ctx) => {
    if (!isTui(ctx) || event.message.role !== "assistant") return;
    reset();
    active = true;
    ttftBase = pendingRequestAt || Date.now();
    pendingRequestAt = 0;
    render(ctx); // 保留已有长窗口速度与首 token 延迟。
    timer = setInterval(() => render(ctx), RENDER_INTERVAL_MS);
    timer.unref?.();
  });

  // 请求发出时刻:比 message_start 更接近真实的起点
  pi.on("before_provider_request", async (_event, ctx) => {
    if (!isTui(ctx)) return;
    const now = Date.now();
    if (active && !firstTokenAt) ttftBase = now; // message_start 已先到
    else pendingRequestAt = now;
  });

  pi.on("message_update", async (event, ctx) => {
    if (!active || !isTui(ctx)) return;
    const e = event.assistantMessageEvent;
    if (e.type !== "text_delta" && e.type !== "thinking_delta" && e.type !== "toolcall_delta") return;

    const now = Date.now();
    if (!firstTokenAt) {
      firstTokenAt = now;
      ttftHistory.push(Math.max(now - ttftBase, 0));
      while (ttftHistory.length > TTFT_SAMPLES) ttftHistory.shift();
      render(ctx); // 首 delta 即更新延迟,无需等待速度样本。
    }
    lastTokenAt = now;
    estimated += estimateTokens(e.delta);
  });

  pi.on("message_end", async (event, ctx) => {
    if (!active || !isTui(ctx) || event.message.role !== "assistant") return;
    stopTimer();
    active = false;
    if (!firstTokenAt) return;

    const msg = event.message as { usage?: { output?: number } };
    const real = msg.usage?.output;
    const exact = typeof real === "number" && real > 0;
    const tokens = exact ? real : estimated;

    // 首尾 delta 间隔过短:流式不成立(缓冲后一次性到达),速度无意义
    const end = Date.now();
    if (lastTokenAt - firstTokenAt < MIN_ELAPSED_MS || tokens <= 0) {
      render(ctx);
      return;
    }

    const ms = end - firstTokenAt;
    records.push({ end, tokens, ms });
    render(ctx);
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    stopTimer();
    if (!isTui(ctx)) return;
    reset();
    show(ctx, undefined);
  });
}
