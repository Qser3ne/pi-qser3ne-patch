import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import fs, { mkdtemp, mkdir, writeFile, symlink, rm, rename } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLifecycleActivity } from "../src/herdr-lifecycle-reader.ts";
import { gateStatusOpen } from "./herdr-io-gate.ts";

const snapshot = (id = "wf") => ({ kind: "pi-subagents.async-status-snapshot", version: 1,
  omitted: { runs: 0, children: 1, byteLimitExceeded: false },
  runs: [{ id, kind: "workflow", state: "running", children: Array.from({ length: 8 }, (_, i) =>
    ({ id: `task-${i}`, kind: "step", state: "complete", agent: "worker" })) }] });
const workflow = (extra = {}) => ({ lifecycleArtifactVersion: 3, runId: "wf", sessionId: "parent", mode: "workflow", state: "running",
  steps: Array.from({ length: 9 }, (_, i) => ({ workflowKey: `task-${i}`, agent: "worker", status: i === 8 ? "running" : "completed", ...(i === 8 ? { runId: "child", async: true } : {}) })), ...extra });
const child = (extra = {}) => ({ lifecycleArtifactVersion: 3, runId: "child", sessionId: "parent", mode: "single", state: "running",
  parentWorkflowRunId: "wf", workflowKey: "task-8", steps: [{ agent: "worker", status: "running" }], ...extra });
async function fixture(t: TestContext) {
  const temp = await mkdtemp(join(tmpdir(), "herdr-lifecycle-"));
  const root = join(temp, "async-subagent-runs");
  await mkdir(join(root, ".active-runs"), { recursive: true });
  t.after(() => rm(temp, { recursive: true, force: true }));
  const put = async (id: string, data: unknown, active = true) => {
    await mkdir(join(root, id), { recursive: true });
    await writeFile(join(root, id, "status.json"), typeof data === "string" ? data : JSON.stringify(data));
    if (active) await writeFile(join(root, ".active-runs", id), "");
  };
  return { root, temp, put, read: (s: unknown = snapshot(), sessionIds = ["parent"]) => readLifecycleActivity(s, { root, sessionIds }) };
}

test("reads ninth workflow child without counting its materialized record twice", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow()); await h.put("child", child());
  assert.deepEqual(await h.read(), { count: 1, approximate: false });
});
test("accepts the installed 0.84 unversioned workflow envelope only with exact session ownership", async (t) => {
  const h = await fixture(t);
  const wf: any = workflow(); delete wf.lifecycleArtifactVersion;
  await h.put("wf", wf); await h.put("child", child());
  assert.deepEqual(await h.read(), { count: 1, approximate: false });
  delete wf.sessionId; await h.put("wf", wf);
  const result = await h.read();
  assert.equal(result.count, 1); assert.equal(result.approximate, true);
});

test("accepts exact UUID or session-file identity but rejects similar foreign paths", async (t) => {
  const h = await fixture(t);
  await h.put("wf", workflow({ sessionId: "/sessions/parent.jsonl" }));
  await h.put("child", child({ sessionId: "/sessions/parent.jsonl" }));
  await h.put("foreign", child({ runId: "foreign", sessionId: "/sessions/parent.jsonl.extra" }));
  assert.deepEqual(await h.read(snapshot(), ["parent", "/sessions/parent.jsonl"]), { count: 1, approximate: false });
  assert.equal((await h.read(snapshot(), ["parent"])).count, 0);
});
test("normal symlinked ancestors of the configured temp root are canonicalized once", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow()); await h.put("child", child());
  const alias = join(h.temp, "alias"); await symlink(h.root, alias);
  // The trusted explicit root may be an alias; run directories below its canonical anchor may not.
  assert.deepEqual(await readLifecycleActivity(snapshot(), { root: alias, sessionIds: ["parent"] }), { count: 1, approximate: false });
});

test("supports configured temporary root without hardcoding uid paths", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow()); await h.put("child", child());
  const old = process.env.PI_SUBAGENTS_TEMP_ROOT; process.env.PI_SUBAGENTS_TEMP_ROOT = h.temp;
  try { assert.equal((await readLifecycleActivity(snapshot(), { sessionIds: ["parent"] })).count, 1); }
  finally { if (old === undefined) delete process.env.PI_SUBAGENTS_TEMP_ROOT; else process.env.PI_SUBAGENTS_TEMP_ROOT = old; }
});
test("missing index still reads snapshot runs but cannot claim a complete scan", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow({ steps: workflow().steps.map(s => ({ ...s, async: false })) }));
  await rm(join(h.root, ".active-runs"), { recursive: true });
  assert.deepEqual(await h.read(), { count: 1, approximate: true });
});
test("empty index does not discard a still-running snapshot root", async (t) => {
  const h = await fixture(t);
  await h.put("wf", workflow({ steps: workflow().steps.map(s => ({ ...s, async: false })) }), false);
  assert.deepEqual(await h.read(), { count: 1, approximate: false });
});
test("missing, corrupt, mismatched and unknown-version records never invent activity", async (t) => {
  const h = await fixture(t);
  for (const data of ["{", workflow({ lifecycleArtifactVersion: 99 }), workflow({ runId: "different" })]) {
    await h.put("wf", data);
    assert.deepEqual(await h.read(), { count: 0, approximate: true });
  }
  await rm(join(h.root, "wf", "status.json"));
  assert.deepEqual(await h.read(), { count: 0, approximate: true });
});
test("rejects traversal and symlink directories/files, including special status files", async (t) => {
  const h = await fixture(t); const outside = join(h.temp, "outside");
  await mkdir(outside); await writeFile(join(outside, "status.json"), JSON.stringify(workflow()));
  await symlink(outside, join(h.root, "wf"));
  assert.equal((await h.read()).count, 0);
  await rm(join(h.root, "wf")); await mkdir(join(h.root, "wf"));
  await symlink(join(outside, "status.json"), join(h.root, "wf", "status.json"));
  assert.equal((await h.read()).count, 0);
  assert.equal((await h.read(snapshot("../outside"))).count, 0);
  await rm(join(h.root, "wf", "status.json")); await mkdir(join(h.root, "wf", "status.json"));
  assert.equal((await h.read()).count, 0);
});
test("oversized files and directory-entry budget degrade instead of scanning without bounds", async (t) => {
  const h = await fixture(t); await h.put("wf", " ".repeat(1024 * 1024 + 1));
  assert.deepEqual(await h.read(), { count: 0, approximate: true });
  await h.put("wf", workflow({ steps: workflow().steps.map(s => ({ ...s, async: false })) }));
  for (let i = 0; i < 260; i++) await writeFile(join(h.root, ".active-runs", `extra-${i}`), "");
  const result = await h.read();
  assert.equal(result.count, 1); assert.equal(result.approximate, true);
});
test("a status replaced by a symlink between validation and open is rejected", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow());
  const outside = join(h.temp, "outside.json"); await writeFile(outside, JSON.stringify(workflow()));
  const gate = gateStatusOpen(t); const pending = h.read(); await gate.started;
  await rm(join(h.root, "wf", "status.json")); await symlink(outside, join(h.root, "wf", "status.json"));
  gate.release();
  assert.deepEqual(await pending, { count: 0, approximate: true });
});

test("pinned run directory cannot be redirected by an ancestor swap-and-restore race", async (t) => {
  const h = await fixture(t);
  const steps = workflow().steps.map(s => ({ ...s, status: "completed", async: false }));
  await h.put("wf", workflow({ steps }));
  const outside = join(h.temp, "outside"), saved = join(h.temp, "saved-wf"), run = join(h.root, "wf");
  await mkdir(outside);
  await writeFile(join(outside, "status.json"), JSON.stringify(workflow({
    steps: workflow().steps.map(s => ({ ...s, async: false })),
  })));
  let swapped = false;
  const swap = async () => {
    if (swapped) return;
    swapped = true; await rename(run, saved); await symlink(outside, run);
  };
  const restore = async () => {
    if (!swapped) return;
    await rm(run); await rename(saved, run); swapped = false;
  };
  const originalLstat = fs.lstat, originalOpen = fs.open;
  const statMock = t.mock.method(fs, "lstat", async (...args: Parameters<typeof fs.lstat>) => {
    if (String(args[0]) === join(run, "status.json")) await swap();
    return originalLstat(...args);
  });
  const openMock = t.mock.method(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const status = String(args[0]).endsWith("/status.json");
    if (status) await swap();
    const handle = await originalOpen(...args);
    if (status) await restore();
    return handle;
  });
  syncBuiltinESMExports();
  try { assert.equal((await h.read()).count, 0); }
  finally { await restore(); statMock.mock.restore(); openMock.mock.restore(); syncBuiltinESMExports(); }
});

test("bytes already consumed by a failed read still spend the cumulative budget", async (t) => {
  const h = await fixture(t);
  await h.put("wf", workflow({ steps: workflow().steps.map(s => ({ ...s, async: false })) }));
  for (let i = 0; i < 10; i++) await h.put(`large-${i}`, child({ runId: `large-${i}`, padding: "x".repeat(1024 * 1024 - 1024) }));
  let actualBytes = 0;
  const original = fs.open;
  const mock = t.mock.method(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    const handle = await original(...args);
    if (String(args[0]).endsWith("/status.json") && (await handle.stat()).size > 900 * 1024) {
      const read = handle.read.bind(handle);
      let calls = 0;
      handle.read = (async (...readArgs: any[]) => {
        if (calls++ > 0) throw new Error("Injected EOF-probe failure");
        const result = await (read as any)(...readArgs);
        actualBytes += result.bytesRead;
        return result;
      }) as typeof handle.read;
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await h.read()).approximate, true);
    assert.ok(actualBytes <= 8 * 1024 * 1024, `consumed ${actualBytes} bytes`);
  } finally { mock.mock.restore(); syncBuiltinESMExports(); }
});

test("total-byte budget cannot silently produce an exact partial count", async (t) => {
  const h = await fixture(t);
  await h.put("wf", workflow({ steps: workflow().steps.map(s => ({ ...s, async: false })) }));
  for (let i = 0; i < 10; i++) await h.put(`large-${i}`, child({ runId: `large-${i}`, padding: "x".repeat(1024 * 1024 - 1024) }));
  const result = await h.read();
  assert.equal(result.approximate, true); assert.ok(result.count >= 1 && result.count < 11);
});

test("abort during file I/O closes the opened handle and rejects", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow());
  const gate = gateStatusOpen(t); const controller = new AbortController();
  const pending = readLifecycleActivity(snapshot(), { root: h.root, sessionIds: ["parent"], signal: controller.signal });
  await gate.started; controller.abort(); gate.release();
  await assert.rejects(pending, { name: "AbortError" }); await gate.finished;
});

test("unavailable pinned directory support declines supplementation instead of using unsafe paths", async (t) => {
  const h = await fixture(t); await h.put("wf", workflow()); await h.put("child", child());
  const original = fs.open;
  const mock = t.mock.method(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    if (String(args[0]) === "/") throw new Error("Pinned traversal unavailable");
    return original(...args);
  });
  syncBuiltinESMExports();
  try { assert.deepEqual(await h.read(), { count: 0, approximate: true }); }
  finally { mock.mock.restore(); syncBuiltinESMExports(); }
});

test("pre-aborted reads stop without publishing a result", async (t) => {
  const h = await fixture(t); const controller = new AbortController(); controller.abort();
  await assert.rejects(readLifecycleActivity(snapshot(), { root: h.root, sessionIds: ["parent"], signal: controller.signal }), { name: "AbortError" });
});
