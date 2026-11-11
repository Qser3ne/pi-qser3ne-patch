import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLifecycleActivity } from "../src/herdr-lifecycle-reader.ts";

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
test("accepts exact UUID or session-file identity but rejects similar foreign paths", async (t) => {
  const h = await fixture(t);
  await h.put("wf", workflow({ sessionId: "/sessions/parent.jsonl" }));
  await h.put("child", child({ sessionId: "/sessions/parent.jsonl" }));
  await h.put("foreign", child({ runId: "foreign", sessionId: "/sessions/parent.jsonl.extra" }));
  assert.deepEqual(await h.read(snapshot(), ["parent", "/sessions/parent.jsonl"]), { count: 1, approximate: false });
  assert.equal((await h.read(snapshot(), ["parent"])).count, 0);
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
test("pre-aborted reads stop without publishing a result", async (t) => {
  const h = await fixture(t); const controller = new AbortController(); controller.abort();
  await assert.rejects(readLifecycleActivity(snapshot(), { root: h.root, sessionIds: ["parent"], signal: controller.signal }), { name: "AbortError" });
});
