import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const repo = fileURLToPath(new URL("..", import.meta.url));

test("production-only package loads through Pi's bundled loader and is selectable by /login ID", async (t) => {
  // No manual jiti aliases: this must exercise exactly the bundled distribution's
  // embedded module map. A production-like sandbox deliberately has no physical
  // pi-ai peer dependency, so unsupported provider subpath imports cannot pass.
  const bundle = process.env.PI_HOST_BUNDLE ?? join(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "bundle", "index.js");
  const host = await import(pathToFileURL(bundle).href);
  const temp = mkdtempSync(join(tmpdir(), "pi-codex-bundle-"));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = temp;
  try {
    const pkg = join(temp, "package");
    cpSync(join(repo, "src"), join(pkg, "src"), { recursive: true });
    cpSync(join(repo, "vendor"), join(pkg, "vendor"), { recursive: true });
    cpSync(join(repo, "package.json"), join(pkg, "package.json"));
    mkdirSync(join(pkg, "node_modules"));
    symlinkSync(dirname(require.resolve("undici/package.json")), join(pkg, "node_modules", "undici"), "dir");
    mkdirSync(join(pkg, "node_modules", "@narumitw"));
    symlinkSync(join(repo, "node_modules", "@narumitw", "pi-tui-kit"), join(pkg, "node_modules", "@narumitw", "pi-tui-kit"), "dir");
    const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
    assert.equal(manifest.name, "pi-qser3ne-patch");
    assert.equal(manifest.repository.url, "https://github.com/Qser3ne/pi-qser3ne-patch.git");
    const upstream = dirname(require.resolve("@narumitw/pi-usage/package.json"));
    const settingsManager = host.SettingsManager.inMemory({ packages: [
      { source: upstream, extensions: [] }, pkg,
    ] });
    const manager = new host.DefaultPackageManager({ cwd: temp, agentDir: temp, settingsManager });
    const resources = await manager.resolve(async () => "error");
    assert.ok(resources.extensions.some((entry: { path: string; enabled: boolean }) => entry.path.startsWith(upstream) && !entry.enabled));
    const paths = resources.extensions.filter((entry: { enabled: boolean }) => entry.enabled).map((entry: { path: string }) => entry.path);
    assert.equal(paths.length, 1, "all features must load through one unified entry");
    const sessions = join(temp, "sessions");
    mkdirSync(sessions);
    const now = Date.now();
    writeFileSync(join(sessions, "today.jsonl"), [
      { type: "session", version: 3, id: "today", cwd: temp, timestamp: new Date(now).toISOString() },
      { type: "message", id: "today-message", timestamp: new Date(now).toISOString(), message: {
        role: "assistant", provider: "fixture", model: "m", timestamp: now,
        usage: { input: 20, cacheRead: 80, cacheWrite: 0, output: 100, totalTokens: 200 },
      } },
    ].map(entry => JSON.stringify(entry)).join("\n") + "\n");
    const loaded = await host.discoverAndLoadExtensions(paths, temp, temp);
    assert.deepEqual(loaded.errors, [], "the real production loader must not skip the extension");
    assert.equal(loaded.extensions.length, 1);
    for (const name of ["daybreak", "fast", "usage", "openai-usage", "sub2api-usage"]) {
      assert.equal(loaded.extensions.filter((ext: { commands: Map<string, unknown> }) => ext.commands.has(name)).length, 1, `exactly one /${name}`);
    }
    const fastCommands = loaded.extensions.flatMap((ext: { commands: Map<string, unknown> }) => [...ext.commands.keys()].filter((name) => name === "fast"));
    assert.equal(fastCommands.length, 1, "the package must expose exactly one original /fast");
    assert.ok(loaded.extensions.some((ext: { commands: Map<string, unknown> }) => ext.commands.has("usage")));
    assert.equal(loaded.extensions[0].commands.has("token"), false, "keep independent token commands separate");
    assert.equal(loaded.extensions[0].commands.has("statusline"), false);
    assert.equal(manifest.devDependencies?.["@narumitw/pi-statusline"], undefined);
    assert.equal(manifest.scripts?.["vendor:pi-statusline"], undefined);
    const registrations = loaded.runtime.pendingNativeProviderRegistrations;
    assert.equal(registrations.length, 1);
    assert.equal(registrations[0].provider.id, "openai-codex-1");

    const credentials = {
      read: async () => undefined, list: async () => [],
      modify: async () => { throw new Error("this smoke test must not write credentials"); },
      delete: async () => { throw new Error("this smoke test must not delete credentials"); },
    };
    const runtime = await host.ModelRuntime.create({ credentials, modelsPath: null, refreshOnCreate: false });
    runtime.registerNativeProvider(registrations[0].provider);
    // Exercise the actual UI's option enumeration and exact-ID matching, not a
    // reimplementation of the provider list used by earlier mock-only tests.
    const options = host.InteractiveMode.prototype.getLoginProviderOptions.call({ session: { modelRuntime: runtime } });
    const matches: any[] = [];
    if (host.InteractiveMode.prototype.findLoginProviderOptions) {
      matches.push(...host.InteractiveMode.prototype.findLoginProviderOptions.call({ getLoginProviderOptions: () => options }, "openai-codex-1"));
    } else {
      // Pi 1.7 moved exact-ID matching into the real command handler.
      await host.InteractiveMode.prototype.handleLoginCommand.call({
        getLoginProviderOptions: () => options,
        startProviderLogin: async (option: unknown) => { matches.push(option); },
        showLoginAuthTypeSelector: () => assert.fail("exact OAuth ID must not be ambiguous"),
        showLoginProviderSelector: () => assert.fail("exact OAuth ID must match"),
      }, "openai-codex-1");
    }
    assert.equal(matches.length, 1);
    assert.equal(matches[0].authType, "oauth");
    assert.ok(matches[0].method.login);
    host.initTheme("dark", false);
    let selected: string | undefined;
    const selector = new host.OAuthSelectorComponent("login", options, (id: string) => { selected = id; }, () => {}, "openai-codex-1");
    const rendered = selector.render(120).join("\n");
    assert.ok(!rendered.includes("No matching providers"));
    assert.ok(rendered.includes("OpenAI Codex 1(legacy)"), "the actual login selector must show the requested display name");
    assert.ok(!rendered.includes("account 2"));
    selector.handleInput("\r");
    assert.equal(selected, "openai-codex-1");
    assert.equal(await runtime.getAuth("openai-codex-1"), undefined);
    // Run the actual bundled entry's complete lifecycle, not an injected controller.
    // No model is selected so quota modules cannot make account/network requests.
    loaded.runtime.getThinkingLevel = () => "high";
    const statuses = new Map<string, string>();
    const footerContainer = { children: [] as any[], clear() { this.children = []; }, addChild(child: any) { this.children.push(child); } };
    const ui = { children: [footerContainer], requestRender() {} };
    const footerOwner: any = { ui, footerContainer, customFooter: undefined,
      extensionWidgetsAbove: new Map(), extensionWidgetsBelow: new Map(), renderWidgets() {} };
    const ctx = {
      mode: "tui", hasUI: true, cwd: temp, model: undefined, scopedModels: [], isIdle: () => true,
      modelRegistry: { getAvailable: () => [{ provider: "fixture", id: "m" }], getAll: () => [] },
      sessionManager: {
        getBranch: () => [], getEntries: () => [{ type: "usage", usage: {
          input: 629000, output: 76000, cacheRead: 35000000, cacheWrite: 1000, totalTokens: 35706000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        } }], getSessionId: () => "today",
        getSessionDir: () => sessions, getSessionName: () => undefined,
        getCwd: () => temp, getEntryCount: () => 0, getLeafId: () => null,
      },
      ui: {
        theme: { fg: (_color: string, text: string) => text }, notify() {},
        setWidget: (...args: any[]) => host.InteractiveMode.prototype.setExtensionWidget.apply(footerOwner, args),
        setFooter: (factory: any) => host.InteractiveMode.prototype.setExtensionFooter.call(footerOwner, factory),
        setStatus(key: string, value?: string) {
          if (value === undefined) statuses.delete(key); else statuses.set(key, value);
        },
      },
    };
    footerOwner.footerDataProvider = { getGitBranch: () => undefined, getAvailableProviderCount: () => 0, getExtensionStatuses: () => statuses };
    footerOwner.footer = new host.FooterComponent({
      state: {}, sessionManager: ctx.sessionManager, getContextUsage: () => undefined,
    }, footerOwner.footerDataProvider);
    footerOwner.footer.dispose = () => assert.fail("wrapper must not dispose host-owned footer");
    footerContainer.addChild(footerOwner.footer);
    assert.match(footerOwner.footer.render(160)[1], /↑629k/, "real native footer exposes seeded usage before wrapping");
    const render = () => footerContainer.children[0].render(160) as string[];
    const emit = async (name: string, event: object) => {
      for (const handler of loaded.extensions[0].handlers.get(name) ?? []) await handler(event, ctx);
    };
    try {
      await emit("session_start", { type: "session_start", reason: "startup" });
      assert.ok(render()[1].includes("📊 today …"), "unified entry must annotate the native second row");
      assert.doesNotMatch(render()[1], /[↑↓]|R35M|W1\.0k/, "unified entry must hide session counters");
      // Wait for disk I/O to complete, with a bounded failure rather than a fixed sleep.
      const deadline = Date.now() + 3000;
      while (!render()[1].includes("📊 today 200 CH 80.0%") && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.ok(render()[1].includes("📊 today 200 CH 80.0%"));
      assert.equal(statuses.has("today-token-usage"), false, "no duplicate on extension status row");
      statuses.set("mcp", "🔌 MCP: 2 servers enabled");
      statuses.set("token-speed", "🚀 63.7 tok/s · 5.5s");
      statuses.set("usage", "🎫 codex 97% ↻ 4d8h");
      statuses.set("worktime", "0s");
      assert.equal(render().length, 3, "real bundle must apply the three-row layout");
      assert.ok(render()[0].includes("no-model"), "native model text moved to row one");
      assert.ok(render()[1].includes("🧠"));
      assert.ok(render()[1].includes("🎫 codex 97% ↻ 4d8h"));
      assert.equal(render()[2], "🔌 MCP: 2 servers enabled 🚀 63.7 tok/s · 5.5s 0s");
      statuses.clear();
      const serverId=randomUUID();let offline=false,queries=0;
      t.mock.method(globalThis,"fetch",async (url:any,init:any)=>{
        if(offline)throw Error("stats offline");
        if(String(url).endsWith("/identity"))return new Response(JSON.stringify({version:1,serverId,serverTime:Date.now()}));
        assert.ok(String(url).endsWith("/query"),"patch must not register or upload");
        queries++;const q=JSON.parse(init.body),usage={input:20,output:800,cacheRead:80,cacheWrite:0,totalTokens:900};
        return new Response(JSON.stringify({scope:"current-models",range:q.range,usage,models:[{provider:"fixture",model:"m",usage,recordCount:1}],recordCount:1,warnings:[],
          remote:{serverId,generatedAt:Date.now(),devices:[],diagnostics:[]}}));
      });
      writeFileSync(join(temp,"pi-token-usage.json"),JSON.stringify({remote:{url:"https://statistics.example.invalid",token:"test-shared-key"}}));
      await emit("turn_end",{type:"turn_end"});
      const globalDeadline=Date.now()+3000;
      while(!render()[1].includes("📊 today 900 CH 80.0%")&&Date.now()<globalDeadline)await new Promise(yes=>setTimeout(yes,10));
      assert.ok(render()[1].includes("📊 today 900 CH 80.0%"));assert.equal(queries,1);
      assert.equal(existsSync(join(temp,"pi-token-usage","remote-v1")),false,"query-only patch creates no upload database");
      offline=true;await emit("turn_end",{type:"turn_end"});
      const offlineDeadline=Date.now()+3000;
      while(!render()[1].includes("📊 today unavailable")&&Date.now()<offlineDeadline)await new Promise(yes=>setTimeout(yes,10));
      assert.ok(render()[1].includes("📊 today unavailable"),"no stale global value or local fallback");
      assert.doesNotMatch(render()[1],/[↑↓]|R35M|W1\\.0k/);
    } finally {
      await emit("session_shutdown", { type: "session_shutdown", reason: "quit" });
      loaded.runtime.invalidate();
    }
    assert.equal(footerContainer.children[0], footerOwner.footer, "shutdown restores the identical native component");
    assert.equal(statuses.has("today-token-usage"), false);
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    rmSync(temp, { recursive: true, force: true });
  }
});
