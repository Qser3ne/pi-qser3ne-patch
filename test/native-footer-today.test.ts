import assert from "node:assert/strict";
import { test } from "node:test";
import { FooterComponent, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Container, visibleWidth, type Component } from "@earendil-works/pi-tui";
import { attachNativeFooterToday } from "../src/native-footer-today.ts";
import { registerTodayTokenStatus } from "../src/today-token-status.ts";
const { initTheme } = await import(new URL("./modes/interactive/theme/theme.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href);
initTheme("dark", false);

function fixture(found = true) {
  const statuses = new Map<string, string>([["speed", "⚡ 42 tok/s"]]);
  const session = { state: { model: { id: "model", provider: "test", contextWindow: 100000 } },
    modelRuntime: { isUsingSubscription: () => false },
    sessionManager: { getEntries: () => [] as any[], getEntryCount: () => 0, getSessionId: () => "test", getLeafId: () => null,
      getCwd: () => "/测试", getSessionName: () => undefined }, getContextUsage: () => ({ contextWindow: 100000, percent: 10 }) };
  const native = new FooterComponent(session as any, { getGitBranch: () => "main", getAvailableProviderCount: () => 1,
    getExtensionStatuses: () => statuses } as any);
  const container = new Container();
  if (found) container.addChild(native);
  const root = new Container(); root.addChild(container);
  let renders = 0, resets = 0, notices = 0, nativeDisposed = 0;
  native.dispose = () => { nativeDisposed++; };
  let custom: (Component & { dispose?(): void }) | undefined;
  const tui = Object.assign(root, { requestRender: () => { renders++; } });
  const setFooter = (factory: any) => {
    custom?.dispose?.(); container.clear();
    custom = factory?.(tui, {}, {});
    if (!factory) resets++;
    container.addChild(custom ?? native);
  };
  const ctx = { mode: "tui", hasUI: true, model: session.state.model, ui: {
    setWidget: (_key: string, factory: any) => { if (factory) factory(tui); },
    setFooter, setStatus: (key: string, value?: string) => { if (value === undefined) statuses.delete(key); else statuses.set(key, value); },
    notify: () => { notices++; },
  } } as unknown as ExtensionContext;
  return { ctx, native, statuses, session, setFooter, render: (width: number) => container.render(width),
    counts: () => ({ renders, resets, notices, nativeDisposed }) };
}

test("reuses native footer and fills only second-line alignment space", () => {
  const h = fixture(), original = h.native.render(160);
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  const lines = h.render(160);
  assert.equal(lines[0], original[0]); assert.equal(lines[2], original[2]);
  assert.ok(lines[1].includes("📊 today 16.5M CH 97.2%"));
  assert.ok(lines[1].includes("10.0%/100k")); assert.ok(lines[1].includes("model"));
  assert.equal(lines.join("\n").split("📊 today").length, 2);
  assert.equal(visibleWidth(lines[1]), visibleWidth(original[1]));
  display.setText("📊 today 20M CH 99.0%");
  assert.ok(h.render(160)[1].includes("20M CH 99.0%"));
  assert.ok(h.counts().renders >= 2);
  display.dispose(); display.dispose();
  assert.deepEqual(h.render(160), original);
  assert.equal(h.counts().nativeDisposed, 0); assert.equal(h.counts().resets, 1);
});

test("narrow terminals preserve all native text exactly", () => {
  const h = fixture(), display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  for (const width of [8, 16, 40]) {
    assert.deepEqual(h.render(width), h.native.render(width));
    for (const line of h.render(width)) assert.ok(visibleWidth(line) <= width);
  }
  display.dispose();
});

test("wrapper does not reclaim another extension's footer or destroy native component", () => {
  const h = fixture(), display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 1M CH 50.0%");
  h.setFooter(() => ({ render: () => ["other"], invalidate() {} }));
  display.dispose(); display.setText("late");
  assert.deepEqual(h.render(100), ["other"]);
  assert.equal(h.counts().resets, 0); assert.equal(h.counts().nativeDisposed, 0);
});

test("missing native component falls back to normal status with notification", () => {
  const h = fixture(false), display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 16.5M CH 97.2%");
  assert.equal(h.counts().notices, 1); assert.equal(h.counts().resets, 0);
  display.dispose(); assert.equal(h.statuses.has("today-token-usage"), false);
});

test("Unicode boundaries and absent second row never overflow or discard original content", () => {
  const h = fixture();
  h.native.render = () => ["directory", "\u001b[2m左    model\u001b[0m", "status"];
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊"); // 2 columns plus one blank on either side fits exactly.
  assert.equal(visibleWidth(h.render(13)[1]), 11);
  assert.ok(h.render(13)[1].includes("📊"));
  display.setText("📊中"); // 4 columns cannot fit into a 4-column gap with padding.
  assert.deepEqual(h.render(13), h.native.render(13));
  h.native.render = () => ["directory"];
  assert.deepEqual(h.render(13), ["directory"]);
  display.dispose();
});

test("controller lifecycle updates the wrapped second row and rejects late callbacks", () => {
  const h = fixture();
  const handlers = new Map<string, (event: any, ctx: ExtensionContext) => void>();
  const changes: Array<() => void> = [];
  let value = "…";
  registerTodayTokenStatus({ on: (name: string, handler: any) => handlers.set(name, handler) } as any, {
    start(_ctx, changed) { changes.push(changed); }, refresh() {}, getText: () => value, dispose() {},
  });
  handlers.get("session_start")!({}, h.ctx);
  value = "16.5M CH 97.2%"; changes[0]!();
  assert.ok(h.render(160)[1].includes("📊 today 16.5M CH 97.2%"));
  assert.equal(h.statuses.has("today-token-usage"), false);
  handlers.get("session_tree")!({}, h.ctx);
  value = "999M CH 99.9%"; changes[0]!();
  assert.ok(!h.render(160)[1].includes("999M"));
  value = "42 CH —"; changes[1]!();
  assert.ok(h.render(160)[1].includes("42 CH —"));
  handlers.get("session_shutdown")!({}, h.ctx);
  assert.deepEqual(h.render(160), h.native.render(160));
  changes[1]!();
  assert.deepEqual(h.render(160), h.native.render(160));
});

test("interior model spaces are never mistaken for available padding", () => {
  const h = fixture();
  h.session.state.model.id = "local" + " ".repeat(30) + "model";
  // Native stats are 18 columns and model is 40: two real alignment columns.
  const width = visibleWidth(h.native.render(160)[1].replace(/ {2,}/, "  "));
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.deepEqual(h.render(width), h.native.render(width));
  display.dispose();
});

test("leading model spaces make the alignment boundary ambiguous and remain untouched", () => {
  const h = fixture();
  h.session.state.model.id = " ".repeat(30) + "model";
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.deepEqual(h.render(100), h.native.render(100));
  display.dispose();
});

test("pre-existing extension container around native footer is not taken over", () => {
  const h = fixture();
  let disposed = false;
  const other = new Container(); other.addChild(h.native);
  Object.assign(other, { dispose: () => { disposed = true; } });
  h.setFooter(() => other);
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.equal(disposed, false);
  assert.equal(h.counts().notices, 1);
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 16.5M CH 97.2%");
  display.dispose();
  assert.equal(h.counts().resets, 0);
});

for (const method of ["setWidget", "setFooter"] as const) test(`rejected ${method} falls back without resetting unowned UI`, () => {
  const h = fixture();
  h.ctx.ui[method] = (() => { throw new Error("unsupported UI"); }) as any;
  const original = h.native.render(160);
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 16.5M CH 97.2%");
  assert.equal(h.counts().notices, 1);
  assert.deepEqual(h.render(160).slice(0, 2), original.slice(0, 2));
  display.dispose();
  assert.equal(h.counts().resets, 0);
});


test("hides native fee and subscription label without changing context, model or other rows", () => {
  const h = fixture();
  h.session.modelRuntime.isUsingSubscription = () => true;
  h.session.state.model.id = "model-$9.999 (sub)";
  const original = h.native.render(160);
  assert.ok(original[1].includes("$0.000 (sub)"));
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  const lines = h.render(160);
  assert.ok(!lines[1].includes("$0.000"));
  assert.ok(lines[1].includes("model-$9.999 (sub)"), "model ID is not a fee field");
  assert.ok(lines[1].includes("10.0%/100k (auto)"));
  assert.ok(lines[1].includes("📊 today 16.5M CH 97.2%"));
  assert.equal(lines[0], original[0]); assert.equal(lines[2], original[2]);
  assert.equal(visibleWidth(lines[1]), visibleWidth(original[1]));
  display.dispose();
  assert.deepEqual(h.render(160), original, "restoring native footer does not change its underlying accounting");
});

test("hides nonzero native fee and truncated fee fragments on narrow terminals", () => {
  const h = fixture();
  h.session.modelRuntime.isUsingSubscription = () => true;
  h.session.sessionManager.getEntries = () => [{ type: "usage", usage: {
    input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 1.234, output: 0, cacheRead: 0, cacheWrite: 0, total: 1.234 },
  } }];
  assert.ok(h.native.render(160)[1].includes("$1.234 (sub)"));
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  for (const width of [1, 4, 8, 12, 16, 40, 100, 160]) {
    const lines = h.render(width);
    assert.ok(!lines[1].includes("$"), `fee hidden at ${width} columns`);
    assert.ok(!lines[1].includes("(sub)"));
    for (const line of lines) assert.ok(visibleWidth(line) <= width);
  }
  display.dispose();
});


function addUsage(h: ReturnType<typeof fixture>) {
  const usage = (input: number, output: number, cacheRead: number, cacheWrite = 0) => ({
    input, output, cacheRead, cacheWrite, totalTokens: input + output + cacheRead + cacheWrite,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  });
  const entries = [
    { type: "usage", usage: usage(629000, 76000, 35000000, 1000) },
    { type: "message", message: { role: "assistant", usage: usage(100, 80, 49900) } },
  ];
  h.session.sessionManager.getEntries = () => entries;
  return entries;
}

test("hides session input/output/cache/hit rate but preserves today, context and accounting", () => {
  const h = fixture(), entries = addUsage(h);
  const original = h.native.render(180);
  for (const value of ["↑629k", "↓76k", "R35M", "W1.0k", "CH99.8%"]) assert.ok(original[1].includes(value), value);
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  const lines = h.render(180);
  for (const value of ["↑629k", "↓76k", "R35M", "W1.0k", "CH99.8%"]) assert.ok(!lines[1].includes(value), value);
  assert.ok(lines[1].includes("10.0%/100k (auto)"));
  assert.ok(lines[1].includes("📊 today 16.5M CH 97.2%"));
  assert.equal(lines[0], original[0]);
  assert.equal(lines[2], original[2]);
  assert.equal(visibleWidth(lines[1]), visibleWidth(original[1]));
  assert.equal(lines[1].indexOf("model"), original[1].indexOf("model"));
  assert.equal(h.session.sessionManager.getEntries(), entries);
  assert.deepEqual(h.native.render(180), original);
  display.dispose();
  assert.deepEqual(h.render(180), original);
});

test("hidden session counters do not leak as truncated fragments on narrow terminals", () => {
  const h = fixture(); addUsage(h);
  const display = attachNativeFooterToday(h.ctx);
  for (let width = 1; width <= 100; width++) {
    const lines = h.render(width);
    assert.doesNotMatch(lines[1], /[↑↓]|R[\d.]|W[\d.]|CH|C\.\.\./, `width ${width}`);
    for (const line of lines) assert.ok(visibleWidth(line) <= width, `width ${width}`);
  }
  display.dispose();
});

test("standalone output/cache counters are hidden even without an input field", () => {
  for (const field of ["output", "cacheRead", "cacheWrite"] as const) {
    const h = fixture();
    h.session.sessionManager.getEntries = () => [{ type: "message", message: { role: "assistant", usage: {
      input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 1000, [field]: 1000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    } } }];
    const display = attachNativeFooterToday(h.ctx);
    assert.doesNotMatch(h.render(160)[1], /↓|R1|W1|CH/);
    assert.ok(h.render(160)[1].includes("10.0%/100k (auto)"));
    display.dispose();
  }
});

test("freed counter columns fit today while colored context remains intact", () => {
  const h = fixture(); addUsage(h);
  h.session.getContextUsage = () => ({ contextWindow: 100000, percent: 95 });
  const original = h.native.render(90);
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  const lines = h.render(90);
  assert.ok(lines[1].includes("95.0%/100k (auto)"));
  assert.ok(lines[1].includes("📊 today 16.5M CH 97.2%"));
  assert.ok(lines[1].includes("model"));
  assert.equal(visibleWidth(lines[1]), visibleWidth(original[1]));
  display.dispose();
});

test("stats-like model IDs and extension statuses are not hidden", () => {
  const h = fixture();
  h.session.state.model.id = "↑629k ↓76k R35M W1k CH99.8%";
  h.statuses.set("another", "↑629k ↓76k R35M CH99.8%");
  const original = h.native.render(180);
  const display = attachNativeFooterToday(h.ctx);
  assert.deepEqual(h.render(180), original);
  display.dispose();
});

test("token-speed status moves to its own line between stats and remaining statuses", () => {
  const h = fixture();
  h.statuses.clear();
  h.statuses.set("mcp", "🔌 MCP: 2 servers enabled");
  h.statuses.set("token-speed", "🚀 143 tok/s · TTFT 1.6s · 121 tok/s");
  h.statuses.set("worktime", "47s");
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 228.3M CH 96.4%");
  const native = h.native.render(160);
  const lines = h.render(160);
  assert.equal(lines.length, 4);
  assert.equal(lines[0], native[0]);
  assert.ok(lines[1].includes("📊 today 228.3M CH 96.4%"));
  assert.equal(lines[2], "🚀 143 tok/s · TTFT 1.6s · 121 tok/s");
  assert.equal(lines[3], "🔌 MCP: 2 servers enabled 47s");
  display.dispose();
  assert.deepEqual(h.render(160), h.native.render(160));
});

test("token-speed alone occupies the third line without an empty status row", () => {
  const h = fixture();
  h.statuses.clear();
  h.statuses.set("token-speed", "🚀 --");
  const display = attachNativeFooterToday(h.ctx);
  const lines = h.render(100);
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "🚀 --");
  display.dispose();
});

test("split keeps remaining statuses joined when token-speed sorts first or last", () => {
  const h = fixture();
  h.statuses.clear();
  h.statuses.set("token-speed", "🚀 12 tok/s");
  h.statuses.set("zzz", "Z status");
  const display = attachNativeFooterToday(h.ctx);
  let lines = h.render(100);
  assert.equal(lines[2], "🚀 12 tok/s");
  assert.equal(lines[3], "Z status");
  h.statuses.delete("zzz");
  h.statuses.set("aaa", "A status");
  lines = h.render(100);
  assert.equal(lines[2], "🚀 12 tok/s");
  assert.equal(lines[3], "A status");
  display.dispose();
});

test("ANSI-styled token-speed text splits without breaking escape sequences", () => {
  const h = fixture();
  h.statuses.clear();
  h.statuses.set("mcp", "\u001b[2m🔌 MCP\u001b[0m");
  h.statuses.set("token-speed", "🚀 \u001b[36m143\u001b[0m tok/s\u001b[2m · TTFT 1.6s\u001b[0m");
  const display = attachNativeFooterToday(h.ctx);
  const lines = h.render(100);
  assert.equal(lines[2], "🚀 \u001b[36m143\u001b[0m tok/s\u001b[2m · TTFT 1.6s\u001b[0m");
  assert.equal(lines[3], "\u001b[2m🔌 MCP\u001b[0m");
  display.dispose();
});

test("a truncated status line is never split", () => {
  const h = fixture();
  h.statuses.clear();
  h.statuses.set("mcp", "🔌 MCP: 2 servers enabled");
  h.statuses.set("token-speed", "🚀 143 tok/s · TTFT 1.6s · 121 tok/s");
  const display = attachNativeFooterToday(h.ctx);
  for (const width of [10, 20, 30]) {
    assert.deepEqual(h.render(width), h.native.render(width));
    for (const line of h.render(width)) assert.ok(visibleWidth(line) <= width);
  }
  display.dispose();
});

test("host-sanitized token-speed text still matches the rendered status line", () => {
  const h = fixture();
  h.statuses.clear();
  h.statuses.set("token-speed", "🚀 12  tok/s\n");
  h.statuses.set("worktime", "47s");
  const display = attachNativeFooterToday(h.ctx);
  const lines = h.render(100);
  assert.equal(lines[2], "🚀 12 tok/s");
  assert.equal(lines[3], "47s");
  display.dispose();
});
