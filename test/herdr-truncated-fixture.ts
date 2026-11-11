import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

export async function truncatedFixture(t: TestContext) {
  const temp = await mkdtemp(join(tmpdir(), "herdr-truncated-"));
  const old = process.env.PI_SUBAGENTS_TEMP_ROOT;
  process.env.PI_SUBAGENTS_TEMP_ROOT = temp;
  t.after(async () => {
    if (old === undefined) delete process.env.PI_SUBAGENTS_TEMP_ROOT; else process.env.PI_SUBAGENTS_TEMP_ROOT = old;
    await rm(temp, { recursive: true, force: true });
  });
  const root = join(temp, "async-subagent-runs");
  await mkdir(join(root, ".active-runs"), { recursive: true });
  const snapshot = { kind: "pi-subagents.async-status-snapshot", version: 1,
    omitted: { runs: 0, children: 1, byteLimitExceeded: false },
    runs: [{ id: "wf", kind: "workflow", state: "running", children: Array.from({ length: 8 }, (_, i) =>
      ({ id: `task-${i}`, kind: "step", agent: "worker", state: "complete" })) }] };
  const update = async (running: boolean) => {
    const steps = Array.from({ length: 9 }, (_, i) => ({ agent: "worker", workflowKey: `task-${i}`,
      status: i === 8 && running ? "running" : "completed", ...(i === 8 ? { async: true, runId: "child" } : {}) }));
    for (const [runId, mode, rows, extra] of [
      ["wf", "workflow", steps, {}],
      ["child", "single", [{ agent: "worker", status: running ? "running" : "complete" }], { parentWorkflowRunId: "wf", workflowKey: "task-8" }],
    ] as const) {
      await mkdir(join(root, runId), { recursive: true });
      await writeFile(join(root, runId, "status.json"), JSON.stringify({ ...(runId === "wf" ? {} : { lifecycleArtifactVersion: 3 }), runId,
        sessionId: "parent", mode, state: running ? "running" : "complete", steps: rows, ...extra }));
      await writeFile(join(root, ".active-runs", runId), "");
    }
  };
  await update(true);
  return { root, snapshot, update };
}
