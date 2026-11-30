import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createRollingUsageController } from "./rolling-token-usage.ts";

const STATUS_KEY = "today-token-usage";

/** Publish statistics without replacing any part of Pi's native UI. */
export function registerTodayTokenStatus(
  pi: ExtensionAPI,
  controller = createRollingUsageController({ agentDir: getAgentDir() }),
): void {
  let owner: { ctx: ExtensionContext } | undefined;
  const isTui = (ctx: ExtensionContext) => ctx.mode === "tui" && ctx.hasUI;
  const clear = () => {
    const previous = owner;
    owner = undefined; // Invalidate callbacks before disposing a scan.
    controller.dispose();
    if (previous) previous.ctx.ui.setStatus(STATUS_KEY, undefined);
  };
  const start = (ctx: ExtensionContext) => {
    clear();
    if (!isTui(ctx)) return;
    const current = { ctx };
    owner = current;
    const publish = () => {
      if (owner === current) current.ctx.ui.setStatus(STATUS_KEY, `📊 today ${controller.getText()}`);
    };
    controller.start(ctx, publish);
    publish();
  };
  pi.on("session_start", (_event, ctx) => start(ctx));
  pi.on("session_tree", (_event, ctx) => start(ctx));
  const refresh = (ctx: ExtensionContext) => {
    if (!owner || !isTui(ctx)) return;
    owner.ctx = ctx;
    controller.refresh(ctx);
  };
  pi.on("turn_end", (_event, ctx) => refresh(ctx));
  pi.on("agent_end", (_event, ctx) => refresh(ctx));
  pi.on("model_select", (_event, ctx) => refresh(ctx));
  pi.on("session_shutdown", () => clear());
}
