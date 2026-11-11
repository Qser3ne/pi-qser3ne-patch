import assert from "node:assert/strict";
import { test } from "node:test";
import { countRunningSubagents } from "../src/herdr-activity.ts";
import { projectLifecycleActivity } from "../src/herdr-lifecycle-activity.ts";

const record = (runId: string, mode = "single", steps: any[] = [{ agent: "worker", status: "running" }], extra = {}) =>
  ({ lifecycleArtifactVersion: 3, runId, sessionId: "parent", mode, state: "running", steps, ...extra });
const row = (index: number, status = "completed", extra = {}) => ({ agent: "worker", workflowKey: `task-${index}`, status, ...extra });
const node = (id: string, kind: string, state: string, children?: any[]) => ({ id, kind, state, agent: kind === "step" ? "worker" : undefined, children });
const snapshot = (runs: any[], children = 1) => ({ kind: "pi-subagents.async-status-snapshot", version: 1,
  omitted: { runs: 0, children, byteLimitExceeded: false }, runs });
const wfSnapshot = () => snapshot([node("wf", "workflow", "running", Array.from({ length: 8 }, (_, i) => node(`task-${i}`, "step", "complete")))]);

test("recovers ninth running workflow step from lifecycle instead of the first-eight display window", () => {
  const s = wfSnapshot();
  const wf = record("wf", "workflow", [...Array.from({ length: 8 }, (_, i) => row(i)), row(8, "running")]);
  assert.deepEqual(countRunningSubagents(s), { count: 0, approximate: true });
  assert.deepEqual(projectLifecycleActivity(s, [wf], true), { count: 1, approximate: false });
});

test("counts all parallel agents beyond eight, excluding queued and host coordination", () => {
  const s = snapshot([node("parallel", "subagent", "running", Array.from({ length: 8 }, (_, i) => node(`step:${i}`, "step", "running")))]);
  assert.deepEqual(projectLifecycleActivity(s, [record("parallel", "parallel", [
    ...Array.from({ length: 10 }, () => ({ agent: "worker", status: "running" })), { agent: "worker", status: "pending" },
  ])], true), { count: 10, approximate: false });
  assert.deepEqual(projectLifecycleActivity(snapshot([], 0), [
    record("host", "workflow", [], { hostSteps: [{ state: "running" }] }),
    record("queued", "single", [{ agent: "worker", status: "pending" }], { state: "queued" }),
  ], true), { count: 0, approximate: false });
});

test("materialized child overrides stale parent step and is never counted twice", () => {
  const wf = record("wf", "workflow", [row(0, "running", { runId: "child", async: true })]);
  const child = record("child", "single", undefined, { parentWorkflowRunId: "wf", workflowKey: "task-0" });
  const s = snapshot([node("wf", "workflow", "running", [node("task-0", "step", "running")])], 0);
  assert.deepEqual(projectLifecycleActivity(s, [wf, child], true), { count: 1, approximate: false });
  assert.deepEqual(projectLifecycleActivity(s, [wf, { ...child, state: "complete", steps: [{ agent: "worker", status: "complete" }] }], true), { count: 0, approximate: false });
});

test("terminal workflow cannot hide a still-running materialized child", () => {
  const wf = record("wf", "workflow", [row(0, "completed", { runId: "child", async: true })], { state: "complete" });
  assert.equal(projectLifecycleActivity(snapshot([], 0), [wf, record("child", "single", undefined, { parentWorkflowRunId: "wf" })], true).count, 1);
});

test("completion returns zero while incomplete reads and malformed records stay approximate", () => {
  const wf = record("wf", "workflow", Array.from({ length: 9 }, (_, i) => row(i)));
  assert.deepEqual(projectLifecycleActivity(wfSnapshot(), [wf], true), { count: 0, approximate: false });
  assert.deepEqual(projectLifecycleActivity(wfSnapshot(), [wf], false), { count: 0, approximate: true });
  assert.deepEqual(projectLifecycleActivity(wfSnapshot(), [null, { runId: "bad" }], true), { count: 0, approximate: true });
});

test("keeps public nested agents missing from lifecycle and does not claim complete nesting", () => {
  const nested = node("nested", "subagent", "running", [node("step:0", "step", "running")]);
  const s = snapshot([node("outer", "subagent", "running", [node("step:0", "step", "running", [nested])])]);
  assert.deepEqual(projectLifecycleActivity(s, [record("outer")], true), { count: 2, approximate: true });
});

test("queued launch placeholders cannot count as actually running agents", () => {
  assert.deepEqual(projectLifecycleActivity(snapshot([], 0), [
    record("queued", "single", [{ agent: "worker", status: "running" }], { state: "queued" }),
  ], true), { count: 0, approximate: false });
});

test("unrelated indexed records do not falsely resolve omissions inside a visible nested tree", () => {
  const s = snapshot([node("wf", "workflow", "running", [node("task-0", "step", "complete")])]);
  assert.deepEqual(projectLifecycleActivity(s, [
    record("wf", "workflow", [row(0)]), record("another"),
  ], true), { count: 1, approximate: true });
});

test("missing workflow record cannot duplicate its public lane and indexed child", () => {
  const s = snapshot([node("wf", "workflow", "running", [node("task-0", "step", "running")])]);
  assert.deepEqual(projectLifecycleActivity(s, [record("child", "single", undefined, {
    parentWorkflowRunId: "wf", workflowKey: "task-0",
  })], false), { count: 1, approximate: true });
});

test("disk child completion replaces stale descendants inside an unknown intermediate run", () => {
  const child = node("child", "subagent", "running", [node("step:0", "step", "running")]);
  const middle = node("middle", "subagent", "complete", [node("step:0", "step", "complete", [child])]);
  const s = snapshot([node("outer", "subagent", "running", [node("step:0", "step", "running", [middle])])]);
  assert.deepEqual(projectLifecycleActivity(s, [
    record("outer"), record("child", "single", [{ agent: "worker", status: "complete" }], { state: "complete" }),
  ], false), { count: 1, approximate: true });
});

test("visible materialized subagent is not counted as recovery of an omitted descendant", () => {
  const s = snapshot([node("wf", "workflow", "running", [
    node("child", "subagent", "running", [node("step:0", "step", "running")]),
  ])]);
  assert.deepEqual(projectLifecycleActivity(s, [
    record("wf", "workflow", [row(0, "running", { runId: "child", async: true })]),
    record("child", "single", undefined, { parentWorkflowRunId: "wf", workflowKey: "task-0" }),
  ], true), { count: 1, approximate: true });
});

test("node and depth budgets degrade without recursion crashes", () => {
  const huge = record("huge", "parallel", Array.from({ length: 5000 }, () => ({ agent: "worker", status: "running" })));
  const result = projectLifecycleActivity(snapshot([], 0), [huge], true);
  assert.equal(result.approximate, true);
  assert.ok(result.count <= 4096);
});
