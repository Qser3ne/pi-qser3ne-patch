// Offline PTY acceptance driver. Only disposable lifecycle fixtures; no model or child execution.
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default function driver(pi) {
  let terminal, temp, owner, unsubscribe;
  const oldRoot = process.env.PI_SUBAGENTS_TEMP_ROOT;
  async function update(running) {
    const root = join(temp, "async-subagent-runs");
    await mkdir(join(root, ".active-runs"), { recursive: true });
    for (const runId of ["wf", "child"]) {
      await mkdir(join(root, runId), { recursive: true });
      const workflow = runId === "wf";
      await writeFile(join(root, runId, "status.json"), JSON.stringify({
        ...(workflow ? {} : { lifecycleArtifactVersion: 3 }),
        runId, sessionId: owner, mode: workflow ? "workflow" : "single",
        state: running ? "running" : "complete",
        ...(workflow ? {} : { parentWorkflowRunId: "wf", workflowKey: "task-8" }),
        steps: workflow ? Array.from({ length: 9 }, (_, i) => ({
          agent: "worker", workflowKey: `task-${i}`, status: i === 8 && running ? "running" : "completed",
          ...(i === 8 ? { async: true, runId: "child" } : {}),
        })) : [{ agent: "worker", status: running ? "running" : "complete" }],
      }));
      await writeFile(join(root, ".active-runs", runId), "");
    }
  }
  pi.on("session_start", async (_event, ctx) => {
    temp = await mkdtemp(join(tmpdir(), "herdr-truncated-pty-"));
    process.env.PI_SUBAGENTS_TEMP_ROOT = temp;
    owner = ctx.sessionManager.getSessionId();
    ctx.ui.setWidget("herdr-truncated-qa", (tui) => {
      terminal = tui.terminal; return { render: () => [], invalidate() {} };
    });
    ctx.ui.setWidget("herdr-truncated-qa", undefined);
    unsubscribe = pi.events.on("subagents:rpc:v1:request", (request) => {
      if (request.version !== 1 || request.method !== "status") return;
      pi.events.emit(`subagents:rpc:v1:reply:${request.requestId}`, {
        version: 1, requestId: request.requestId, success: true,
        data: { asyncSnapshot: { kind: "pi-subagents.async-status-snapshot", version: 1,
          omitted: { runs: 0, children: 1, byteLimitExceeded: false },
          runs: [{ id: "wf", kind: "workflow", state: "running", children: Array.from({ length: 8 }, (_, i) =>
            ({ id: `task-${i}`, kind: "step", state: "complete", agent: "worker" })) }],
        } },
      });
    });
    await update(false);
    pi.events.emit("subagents:rpc:v1:ready", { version: 1 });
  });
  pi.registerCommand("herdr-truncated-count", {
    description: "Offline QA: ninth workflow child running (1) or complete (0)",
    handler: async (args) => {
      if (!["0", "1"].includes(args.trim())) throw new Error("Expected 0 or 1");
      await update(args.trim() === "1");
      terminal.setProgramStatus({ state: "done", app: "pi", message: "truncated QA" });
      pi.events.emit("subagent:jobs-changed", { version: 1 });
    },
  });
  pi.registerCommand("herdr-truncated-block", {
    description: "Offline QA: simulate blocked/question or release it",
    handler: async (args) => terminal.setProgramStatus(args.trim() === "1"
      ? { state: "blocked", app: "pi", kind: "question" }
      : { state: "done", app: "pi", message: "truncated QA" }),
  });
  pi.on("session_shutdown", async () => {
    unsubscribe?.();
    if (oldRoot === undefined) delete process.env.PI_SUBAGENTS_TEMP_ROOT; else process.env.PI_SUBAGENTS_TEMP_ROOT = oldRoot;
    if (temp) await rm(temp, { recursive: true, force: true });
  });
}
