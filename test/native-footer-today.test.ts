import assert from "node:assert/strict";
import { test } from "node:test";
import { homedir } from "node:os";
import { FooterComponent, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Container, stripTerminalSequences, visibleWidth, type Component } from "@earendil-works/pi-tui";
import { attachNativeFooterToday } from "../src/native-footer-today.ts";
import { registerTodayTokenStatus } from "../src/today-token-status.ts";
const { initTheme } = await import(new URL("./modes/interactive/theme/theme.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href);
initTheme("dark", false);

function fixture(found = true) {
  const statuses = new Map<string, string>();
  const session: any = {
    state: { model: { id: "gpt-6.1-sol", provider: "openai-codex", contextWindow: 272000, reasoning: true }, thinkingLevel: "high" },
    modelRuntime: { isUsingSubscription: () => false },
    sessionManager: { getEntries: () => [], getEntryCount: () => 0, getSessionId: () => "test", getLeafId: () => null,
      getCwd: () => `${homedir()}/application/pi-extensions`, getSessionName: () => undefined },
    getContextUsage: () => ({ contextWindow: 272000, percent: 3.3 }),
  };
  const footerData: any = { getGitBranch: () => "main", getAvailableProviderCount: () => 2,
    getExtensionStatuses: () => statuses };
  const native = new FooterComponent(session, footerData);
  const container = new Container();
  if (found) container.addChild(native);
  const root = new Container(); root.addChild(container);
  let renders = 0, resets = 0, notices = 0, nativeDisposed = 0;
  native.dispose = () => { nativeDisposed++; };
  let custom: (Component & { dispose?(): void }) | undefined;
  const tui = Object.assign(root, { requestRender: () => { renders++; } });
  const theme = { fg: (_color: string, text: string) => text };
  const setFooter = (factory: any) => {
    custom?.dispose?.(); container.clear();
    custom = factory?.(tui, theme, footerData);
    if (!factory) resets++;
    container.addChild(custom ?? native);
  };
  const ctx = { mode: "tui", hasUI: true, cwd: session.sessionManager.getCwd(),
    get model() { return session.state.model; }, ui: {
      theme,
      setWidget: (_key: string, factory: any) => { if (factory) factory(tui); },
      setFooter, setStatus: (key: string, value?: string) => { if (value === undefined) statuses.delete(key); else statuses.set(key, value); },
      notify: () => { notices++; },
    } } as unknown as ExtensionContext;
  return { ctx, native, statuses, session, footerData, setFooter, render: (width: number) => container.render(width),
    counts: () => ({ renders, resets, notices, nativeDisposed }) };
}
const plain = (lines: string[]) => lines.map(stripTerminalSequences);

function addUsage(h: ReturnType<typeof fixture>) {
  const usage = (input: number, output: number, cacheRead: number, cacheWrite = 0) => ({
    input, output, cacheRead, cacheWrite, totalTokens: input + output + cacheRead + cacheWrite,
    cost: { input: 1.234, output: 0, cacheRead: 0, cacheWrite: 0, total: 1.234 },
  });
  const entries = [
    { type: "usage", usage: usage(629000, 76000, 35000000, 1000) },
    { type: "message", message: { role: "assistant", usage: usage(100, 80, 49900) } },
  ];
  h.session.sessionManager.getEntries = () => entries;
  return entries;
}

test("context icon has a space and auto is hidden without disabling auto-compaction", () => {
  const h = fixture();
  h.session.getContextUsage = () => ({ contextWindow: 272000, percent: 60.7 });
  h.session.state.model.id = "model (auto)";
  const display = attachNativeFooterToday(h.ctx);
  for (const enabled of [true, false]) {
    h.native.setAutoCompactEnabled(enabled);
    const lines = plain(h.render(160));
    assert.equal(lines[1], "🧠 60.7%/272k");
    assert.ok(lines[0].includes("model (auto)"), "only the context annotation is hidden");
    assert.equal(plain(h.native.render(160))[1].includes("60.7%/272k (auto)"), enabled);
  }
  display.dispose();
});

test("three rows align path/model, context/today/quota, then MCP/timing/other statuses", () => {
  const h = fixture(), original = h.native.render(160);
  h.statuses.set("usage", "🎫 codex 97% ↻ 4d8h");
  h.statuses.set("mcp", "🔌 MCP: 2 servers enabled");
  h.statuses.set("token-speed", "🚀 63.7 tok/s · 5.5s");
  h.statuses.set("worktime", "0s");
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 37.7M CH 97.4%");
  const lines = plain(h.render(160));
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith("~/application/pi-extensions (main)"));
  assert.ok(lines[0].endsWith("(openai-codex) gpt-6.1-sol • high"));
  assert.equal(visibleWidth(lines[0]), 160);
  assert.equal(lines[1], "🧠 3.3%/272k 📊 today 37.7M CH 97.4% 🎫 codex 97% ↻ 4d8h");
  assert.equal(lines[2], "🔌 MCP: 2 servers enabled 🚀 63.7 tok/s · 5.5s 0s");
  assert.equal(h.statuses.has("today-token-usage"), false);
  display.setText("📊 today 42M CH 99.0%");
  assert.match(h.render(160)[1], /42M CH 99.0%/);
  assert.ok(h.counts().renders >= 2);
  h.statuses.clear(); display.dispose(); display.dispose();
  assert.deepEqual(h.render(160), original);
  assert.equal(h.counts().nativeDisposed, 0); assert.equal(h.counts().resets, 1);
});

test("quota is routed by key, including updates, removals and equal unrelated text", () => {
  const h = fixture();
  h.statuses.set("usage", "🎫 same");
  h.statuses.set("sub2api-usage", "📊 alias 80%");
  h.statuses.set("other", "🎫 same");
  const display = attachNativeFooterToday(h.ctx);
  assert.equal(plain(h.render(160))[1], "🧠 3.3%/272k 📊 alias 80% 🎫 same");
  assert.equal(plain(h.render(160))[2], "🎫 same");
  h.statuses.set("usage", "🎫 new"); h.statuses.delete("sub2api-usage");
  assert.equal(plain(h.render(160))[1], "🧠 3.3%/272k 🎫 new");
  h.statuses.delete("usage");
  assert.equal(plain(h.render(160))[1], "🧠 3.3%/272k");
  display.dispose();
});

test("MCP leads the third row, timing follows, and unrelated statuses keep stable order", () => {
  const h = fixture();
  h.statuses.set("aaa", "A"); h.statuses.set("zzz", "Z");
  h.statuses.set("mcp", "🔌 MCP"); h.statuses.set("token-speed", "🚀 42 tok/s · 1.0s");
  const display = attachNativeFooterToday(h.ctx);
  assert.equal(plain(h.render(160))[2], "🔌 MCP 🚀 42 tok/s · 1.0s A Z");
  h.statuses.delete("mcp");
  assert.equal(plain(h.render(160))[2], "A 🚀 42 tok/s · 1.0s Z");
  h.statuses.clear(); h.statuses.set("token-speed", "800ms");
  assert.equal(plain(h.render(160))[2], "800ms");
  h.statuses.clear();
  assert.equal(h.render(160).length, 2);
  display.dispose();
});

test("newlines and repeated spaces in statuses remain single-line and ANSI colors survive", () => {
  const h = fixture();
  h.statuses.set("mcp", "\u001b[36m🔌 MCP\u001b[0m");
  h.statuses.set("token-speed", "🚀 \u001b[35m63.7\u001b[0m tok/s\n ·  5.5s\t");
  const display = attachNativeFooterToday(h.ctx);
  const row = h.render(160)[2];
  assert.equal(stripTerminalSequences(row), "🔌 MCP 🚀 63.7 tok/s · 5.5s");
  assert.ok(row.includes("\u001b[36m")); assert.ok(row.includes("\u001b[35m"));
  assert.doesNotMatch(row, /[\r\n\t]/);
  display.dispose();
});

test("live model, thinking, routed model, branch, auto, context and session name remain host-owned", () => {
  const h = fixture(), display = attachNativeFooterToday(h.ctx);
  h.session.state.model = { id: "本地  模型", provider: "local", reasoning: true, contextWindow: 100000 };
  h.footerData.getGitBranch = () => "feature";
  h.footerData.getAvailableProviderCount = () => 1;
  h.session.state.thinkingLevel = "off";
  h.session.sessionManager.getSessionName = () => "本次会话";
  h.session.routedModel = { model: { id: "actual" }, thinkingLevel: "low" };
  h.session.getContextUsage = () => ({ contextWindow: 100000, percent: 95 });
  h.native.setAutoCompactEnabled(false);
  const lines = plain(h.render(180));
  assert.match(lines[0], /\(feature\) • 本次会话/);
  assert.ok(lines[0].endsWith("(local) 本地  模型 • thinking off → actual • low"));
  assert.equal(lines[1], "🧠 95.0%/100k");
  assert.ok(h.render(180)[1].includes("\u001b["), "host context warning color retained");
  display.dispose();
});

test("narrow terminals truncate from full native data without leaking counters or fee fragments", () => {
  const h = fixture(); addUsage(h);
  h.session.modelRuntime.isUsingSubscription = () => true;
  h.statuses.set("aaa", "earlier unrelated status ".repeat(5));
  h.statuses.set("mcp", "🔌 MCP: 2 servers enabled");
  h.statuses.set("token-speed", "🚀 63.7 tok/s · 5.5s");
  h.statuses.set("usage", "🎫 codex 97% ↻ 4d8h");
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 37.7M CH 97.4%");
  for (let width = 1; width <= 180; width++) {
    const lines = h.render(width);
    assert.equal(lines.length, 3);
    for (const line of lines) assert.ok(visibleWidth(line) <= width, `width ${width}: ${line}`);
    assert.doesNotMatch(lines[1], /[↑↓$]|R35|W1|CH99|\(sub\)/, `width ${width}`);
  }
  assert.ok(plain(h.render(25))[1].startsWith("🧠 3.3%/272k"), "context survives native narrow truncation");
  display.dispose();
});

test("Unicode paths/models and long internal model spaces do not become padding", () => {
  const h = fixture();
  h.session.sessionManager.getCwd = () => "/测试/🧪";
  h.session.state.model.id = "local" + " ".repeat(30) + "模型🧪";
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16M CH 90.0%");
  const lines = plain(h.render(160));
  assert.ok(lines[0].startsWith("/测试/🧪 (main)"));
  assert.ok(lines[0].endsWith("local" + " ".repeat(30) + "模型🧪 • high"));
  assert.equal(lines[1], "🧠 3.3%/272k 📊 today 16M CH 90.0%");
  for (const width of [1, 2, 8, 25, 40, 90]) {
    for (const line of h.render(width)) assert.ok(visibleWidth(line) <= width);
  }
  display.dispose();
});

test("session accounting stays intact and stats-like model/status text is not stripped", () => {
  const h = fixture(), entries = addUsage(h);
  h.session.state.model.id = "↑629k R35M CH99.8% $9.999 (sub)";
  h.statuses.set("another", "↑629k ↓76k R35M CH99.8%");
  const original = h.native.render(180);
  const display = attachNativeFooterToday(h.ctx);
  assert.ok(plain(h.render(180))[0].endsWith("↑629k R35M CH99.8% $9.999 (sub) • high"));
  assert.equal(plain(h.render(180))[2], "↑629k ↓76k R35M CH99.8%");
  assert.equal(plain(h.render(180))[1], "🧠 3.3%/272k");
  assert.equal(h.session.sessionManager.getEntries(), entries);
  assert.deepEqual(h.native.render(180), original);
  display.dispose(); assert.deepEqual(h.render(180), original);
});

test("controller lifecycle updates row two, rebuilds and rejects late callbacks", () => {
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
  changes[1]!(); assert.deepEqual(h.render(160), h.native.render(160));
});

test("wrapper does not reclaim another footer or dispose the native component", () => {
  const h = fixture(), display = attachNativeFooterToday(h.ctx);
  h.setFooter(() => ({ render: () => ["other"], invalidate() {} }));
  display.dispose(); display.setText("late");
  assert.deepEqual(h.render(100), ["other"]);
  assert.equal(h.counts().resets, 0); assert.equal(h.counts().nativeDisposed, 0);
});

test("missing native component falls back with notification and clears status on disposal", () => {
  const h = fixture(false), display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 16.5M CH 97.2%");
  assert.equal(h.counts().notices, 1); assert.equal(h.counts().resets, 0);
  display.dispose(); assert.equal(h.statuses.has("today-token-usage"), false);
});

test("a pre-existing wrapper around native footer is not taken over", () => {
  const h = fixture();
  let disposed = false;
  const other = new Container(); other.addChild(h.native);
  Object.assign(other, { dispose: () => { disposed = true; } });
  h.setFooter(() => other);
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 16.5M CH 97.2%");
  assert.equal(disposed, false); assert.equal(h.counts().notices, 1);
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 16.5M CH 97.2%");
  display.dispose(); assert.equal(h.counts().resets, 0);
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
  display.dispose(); assert.equal(h.counts().resets, 0);
});

test("standalone output/cache counters do not obstruct context extraction", () => {
  for (const field of ["output", "cacheRead", "cacheWrite"] as const) {
    const h = fixture();
    h.session.sessionManager.getEntries = () => [{ type: "message", message: { role: "assistant", usage: {
      input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 1000, [field]: 1000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    } } }];
    const display = attachNativeFooterToday(h.ctx);
    assert.equal(plain(h.render(160))[1], "🧠 3.3%/272k");
    display.dispose();
  }
});

test("unknown context usage retains the host question mark", () => {
  const h = fixture();
  h.session.getContextUsage = () => ({ contextWindow: 272000, percent: null });
  const display = attachNativeFooterToday(h.ctx);
  assert.equal(plain(h.render(160))[1], "🧠 ?/272k");
  display.dispose();
});

test("additional native rows are not silently discarded by an unsupported layout", () => {
  const h = fixture(), original = h.native.render.bind(h.native);
  h.native.render = width => [...original(width), "new host row"];
  // Include a regular extension row, so this now has four rows.
  h.statuses.set("other", "extension");
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 1M CH 50.0%");
  assert.ok(h.render(160).includes("new host row"));
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 1M CH 50.0%");
  display.dispose();
});

test("a live incompatible model falls back once and keeps today updates", () => {
  const h = fixture(), display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 1M CH 50.0%");
  h.session.state.model.id = " ambiguous model";
  h.render(160); h.render(160);
  assert.equal(h.counts().notices, 1);
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 1M CH 50.0%");
  display.setText("📊 today 2M CH 60.0%");
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 2M CH 60.0%");
  display.dispose();
  assert.equal(h.statuses.has("today-token-usage"), false);
  assert.deepEqual(h.render(160), h.native.render(160));
});

test("replacing an incompatible wrapper clears its fallback status without reclaiming UI", () => {
  const h = fixture();
  h.session.state.model.id = " ambiguous model";
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 1M CH 50.0%");
  h.setFooter(() => ({ render: () => ["other"], invalidate() {} }));
  assert.equal(h.statuses.has("today-token-usage"), false);
  display.dispose(); display.setText("late");
  assert.deepEqual(h.render(100), ["other"]);
  assert.equal(h.counts().resets, 0);
});

test("unknown native layout is left untouched and today falls back to a standard status", () => {
  const h = fixture();
  h.native.render = () => ["directory", "unknown layout"];
  const display = attachNativeFooterToday(h.ctx);
  display.setText("📊 today 1M CH 50.0%");
  assert.deepEqual(h.render(80), ["directory", "unknown layout"]);
  assert.equal(h.statuses.get("today-token-usage"), "📊 today 1M CH 50.0%");
  assert.equal(h.counts().notices, 1);
  display.dispose(); assert.equal(h.statuses.has("today-token-usage"), false);
});
