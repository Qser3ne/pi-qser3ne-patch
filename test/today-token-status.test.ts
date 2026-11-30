import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { registerTodayTokenStatus } from "../src/today-token-status.ts";

function fixture() {
  const handlers = new Map<string, (event: any, ctx: ExtensionContext) => void>();
  const callbacks: Array<() => void> = [];
  const refreshes: ExtensionContext[] = [];
  let starts = 0, disposals = 0, text = "…";
  const controller = {
    start(_ctx: ExtensionContext, changed: () => void) { starts++; text = "…"; callbacks.push(changed); },
    refresh(ctx: ExtensionContext) { refreshes.push(ctx); },
    getText: () => text,
    dispose() { disposals++; },
  };
  registerTodayTokenStatus({ on: (name: string, handler: any) => handlers.set(name, handler) } as unknown as ExtensionAPI, controller);
  function context(mode = "tui", hasUI = true) {
    const values: Array<string | undefined> = [];
    const ctx = { mode, hasUI, ui: { setStatus(key: string, value?: string) {
      assert.equal(key, "today-token-usage"); values.push(value);
    } } } as unknown as ExtensionContext;
    return { ctx, values };
  }
  return { context, callbacks, refreshes, counts: () => ({ starts, disposals }),
    text(value: string) { text = value; }, emit(name: string, ctx: ExtensionContext) { handlers.get(name)!({}, ctx); } };
}

test("publishes pending, totals and failure through native status and clears on shutdown", () => {
  const h = fixture(), a = h.context();
  h.emit("session_start", a.ctx);
  assert.deepEqual(a.values, ["📊 today …"]);
  h.text("12.3M CH 85.2%"); h.callbacks[0]!();
  assert.equal(a.values.at(-1), "📊 today 12.3M CH 85.2%");
  h.text("unavailable"); h.callbacks[0]!();
  assert.equal(a.values.at(-1), "📊 today unavailable");
  h.emit("session_shutdown", a.ctx);
  assert.equal(a.values.at(-1), undefined);
  const length = a.values.length;
  h.callbacks[0]!();
  assert.equal(a.values.length, length);
  assert.ok(h.counts().disposals > 0);
});

for (const event of ["session_start", "session_tree"]) test(`${event} clears old status and rejects late owner callbacks`, () => {
  const h = fixture(), a = h.context(), b = h.context();
  h.emit("session_start", a.ctx);
  h.emit(event, b.ctx);
  assert.equal(a.values.at(-1), undefined);
  assert.deepEqual(b.values, ["📊 today …"]);
  const length = b.values.length;
  h.text("999 CH —"); h.callbacks[0]!();
  assert.equal(b.values.length, length);
  h.text("42 CH —"); h.callbacks[1]!();
  assert.equal(b.values.at(-1), "📊 today 42 CH —");
  for (const name of ["turn_end", "agent_end", "model_select"]) h.emit(name, b.ctx);
  assert.deepEqual(h.refreshes, [b.ctx, b.ctx, b.ctx]);
  h.emit("session_shutdown", b.ctx);
});

for (const [mode, hasUI] of [["rpc", true], ["json", false], ["print", false], ["tui", false]] as const)
test(`${mode}/UI=${hasUI} does not scan or publish`, () => {
  const h = fixture(), a = h.context(mode, hasUI);
  h.emit("session_start", a.ctx);
  h.emit("model_select", a.ctx);
  h.emit("session_shutdown", a.ctx);
  assert.equal(h.counts().starts, 0);
  assert.deepEqual(h.refreshes, []);
  assert.deepEqual(a.values, []);
});
