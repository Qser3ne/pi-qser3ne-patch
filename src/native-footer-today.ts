import { FooterComponent, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { sliceByColumn, stripTerminalSequences, truncateToWidth, visibleWidth, type Component, type TUI } from "@earendil-works/pi-tui";
import { STATUS_KEY as TOKEN_SPEED_STATUS_KEY } from "./token-speed.ts";

const STATUS_KEY = "today-token-usage";
const WIDGET_KEY = "qser3ne:find-native-footer";
const QUOTA_KEYS = new Set(["usage", "sub2api-usage"]);

function findNative(root: Component): FooterComponent | undefined {
  type Tree = Component & { children?: readonly Component[] };
  // Only accept the host's direct, single-child footer slot, not another wrapper.
  const candidates = ((root as Tree).children ?? []).flatMap(slot => {
    const children = (slot as Tree).children;
    return children?.length === 1 && children[0] instanceof FooterComponent ? [children[0]] : [];
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** Hide presentation-only counters/fee, not model IDs, statuses or accounting. */
function hideSessionStats(line: string): string {
  const gap = / {2,}/.exec(line);
  const prefix = gap ? line.slice(0, gap.index) : line;
  const cleaned = prefix
    .replace(/\$(?:\d+(?:\.\d*)?)?(?: \((?:sub\)?|su|s)?)? ?/, "")
    .replace(/^((?:\x1b\[[\d;]*m)*)(?:(?:[↑↓RW]|CH)[\d.kM%]*(?: |(?=\x1b|$))|C\.{0,3}(?=\x1b|$))+/, "$1");
  if (cleaned === prefix) return line;
  if (!gap) return cleaned;
  return cleaned + " ".repeat(gap[0].length + visibleWidth(prefix) - visibleWidth(cleaned))
    + line.slice(gap.index + gap[0].length);
}

/** Obtain untruncated host text before reflowing it to the actual terminal width. */
function nativeRows(native: FooterComponent, ctx: ExtensionContext, width: number) {
  // A generous render width avoids the host dropping context/provider/model first.
  // Account for exceptionally long model IDs/paths, without reading private state.
  const sourceWidth = Math.max(4096, width, visibleWidth(ctx.model?.id ?? "") + 512, visibleWidth(ctx.cwd ?? "") + 512);
  const lines = native.render(sourceWidth);
  if (lines.length < 2 || lines.length > 3 || /^\s|\s$/.test(ctx.model?.id ?? "")) return undefined;
  const stats = hideSessionStats(lines[1]);
  const plain = stripTerminalSequences(stats);
  const gap = / {2,}/.exec(plain);
  if (!gap) return undefined;
  const context = plain.slice(0, gap.index);
  // Do not reinterpret an unknown host layout as context/model information.
  if (!/^(?:\?|\d+(?:\.\d+)?%)\/\d+(?:\.\d+)?[kMB]?(?: \(auto\))?(?: • xp)?$/.test(context)) return undefined;
  const modelAt = gap.index + gap[0].length;
  const model = plain.slice(modelAt);
  if (!model) return undefined;
  // sliceByColumn carries the host's ANSI styles into each independently moved part.
  const styledContext = sliceByColumn(stats, 0, visibleWidth(context), true) + "\x1b[0m";
  let styledModel = sliceByColumn(stats, visibleWidth(plain.slice(0, modelAt)), visibleWidth(model), true) + "\x1b[0m";
  const provider = ctx.model?.provider;
  if (provider && !model.startsWith(`(${provider}) `)) {
    styledModel = ctx.ui.theme.fg("dim", `(${provider}) `) + styledModel;
  }
  return { path: lines[0], context: styledContext, model: styledModel };
}

function truncate(text: string, width: number, ellipsis: string): string {
  return width > 0 ? truncateToWidth(text, width, ellipsis) : "";
}

function alignModel(path: string, model: string, width: number, ellipsis: string): string {
  // On overlap, shorten the path first while reserving a small readable path prefix.
  const right = truncate(model, Math.max(0, width - Math.min(12, visibleWidth(path)) - 2), ellipsis);
  if (!right) return truncate(path, width, ellipsis);
  const left = truncate(path, width - visibleWidth(right) - 2, ellipsis);
  return left + " ".repeat(Math.max(2, width - visibleWidth(left) - visibleWidth(right))) + right;
}

/** Mirror the host's single-line status sanitization. */
function sanitizeStatus(text: string): string {
  return text.replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim();
}

/** Reuse the host-owned instance, including its live session and settings. */
export function attachNativeFooterToday(ctx: ExtensionContext): { setText(text: string): void; dispose(): void } {
  let native: FooterComponent | undefined;
  let tui: TUI | undefined;
  let text = "";
  let active = true;
  let installed = false;
  let compatible = false;
  let warned = false;
  const warn = () => {
    if (warned) return;
    warned = true;
    ctx.ui.notify?.("三行状态栏无法应用，今日统计已回退扩展状态行。", "warning");
  };
  try {
    // setFooter clears the native container before invoking its factory: capture first.
    ctx.ui.setWidget(WIDGET_KEY, (root) => {
      tui = root;
      native = findNative(root);
      return { render: () => [], invalidate() {} };
    });
  } catch {
    native = undefined;
    tui = undefined;
  } finally {
    try { ctx.ui.setWidget?.(WIDGET_KEY, undefined); } catch { /* Unsupported host. */ }
  }
  if (native && tui) {
    const original = native;
    try {
      compatible = nativeRows(original, ctx, 80) !== undefined;
      ctx.ui.setFooter((_root, theme, footerData) => {
        compatible = compatible && typeof footerData?.getExtensionStatuses === "function";
        installed = true;
        return {
          render(width) {
            if (!active || !compatible) return original.render(width);
            const rows = nativeRows(original, ctx, width);
            if (!rows) {
              // Host layout changed: stop interpreting it and use standard statuses.
              compatible = false;
              ctx.ui.setStatus(STATUS_KEY, text || undefined);
              warn();
              return original.render(width);
            }
            const entries = [...footerData.getExtensionStatuses()]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, value]) => [key, sanitizeStatus(value)] as const)
              .filter(([, value]) => value);
            const quota = entries.filter(([key]) => QUOTA_KEYS.has(key)).map(([, value]) => value);
            const rest = entries.filter(([key]) => !QUOTA_KEYS.has(key));
            const mcpAt = rest.findIndex(([key]) => key === "mcp");
            if (mcpAt >= 0) {
              const [mcp] = rest.splice(mcpAt, 1);
              const timingAt = rest.findIndex(([key]) => key === TOKEN_SPEED_STATUS_KEY);
              const timing = timingAt >= 0 ? rest.splice(timingAt, 1) : [];
              rest.unshift(mcp, ...timing);
            }
            const stats = ["🧠 " + rows.context.replace(" (auto)", ""), sanitizeStatus(text), ...quota].filter(Boolean).join(" ");
            const ellipsis = theme.fg("dim", "...");
            const result = [alignModel(rows.path, rows.model, width, ellipsis), truncate(stats, width, ellipsis)];
            if (rest.length) result.push(truncate(rest.map(([, value]) => value).join(" "), width, ellipsis));
            return result;
          },
          invalidate: () => original.invalidate(),
          dispose() {
            if (!compatible) ctx.ui.setStatus(STATUS_KEY, undefined);
            active = false; // The native instance belongs to Pi.
          },
        };
      });
    } catch {
      installed = false;
      active = true;
    }
  }
  if (!installed || !compatible) warn();
  return {
    setText(next) {
      if (!active) return;
      text = next;
      if (installed && compatible) tui?.requestRender();
      else ctx.ui.setStatus(STATUS_KEY, text);
    },
    dispose() {
      if (!active) return;
      active = false;
      if (!compatible) ctx.ui.setStatus(STATUS_KEY, undefined);
      if (installed) ctx.ui.setFooter(undefined);
    },
  };
}
