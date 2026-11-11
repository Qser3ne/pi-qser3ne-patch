import { countRunningSubagents, isRecord, type ActivityCount } from "./herdr-activity.ts";

type Row = Record<string, unknown>;
const STATES = new Set(["running", "queued", "pending", "complete", "completed", "failed", "partial", "paused", "stopped", "rejected"]);
const MODES = new Set(["single", "parallel", "chain", "workflow"]);

/** Read-only v3 compatibility projection. Records have already passed the reader's ownership checks. */
export function projectLifecycleActivity(snapshot: unknown, records: readonly unknown[], complete: boolean): ActivityCount {
  const source = isRecord(snapshot) ? snapshot : {};
  const omitted = isRecord(source.omitted) ? source.omitted : {};
  let approximate = !complete || omitted.runs !== 0 || omitted.byteLimitExceeded !== false;
  let budget = 4096;
  let recovered = 0;
  const jobs = new Map<string, Row>();
  for (const record of records) {
    if (!isRecord(record) || record.lifecycleArtifactVersion !== 3 || typeof record.runId !== "string"
      || !MODES.has(String(record.mode)) || !STATES.has(String(record.state)) || !Array.isArray(record.steps)) {
      approximate = true;
      continue;
    }
    jobs.set(record.runId, record);
  }
  const publicRuns = new Map<string, Row>();
  const seen = new Set<object>();
  function index(node: unknown, depth: number): void {
    if (--budget < 0 || depth > 32 || !isRecord(node) || seen.has(node)) { approximate = true; return; }
    seen.add(node);
    if ((node.kind === "subagent" || node.kind === "workflow") && typeof node.id === "string") publicRuns.set(node.id, node);
    if (Array.isArray(node.children)) for (const child of node.children) index(child, depth + 1);
  }
  if (Array.isArray(source.runs)) for (const run of source.runs) index(run, 0);
  else approximate = true;
  // Child-owned linkage remains useful when the coordinator file is missing.
  const replacedLanes = new Set<object>();
  for (const [id, job] of jobs) {
    if (typeof job.parentWorkflowRunId !== "string" || typeof job.workflowKey !== "string") continue;
    const parent = publicRuns.get(job.parentWorkflowRunId);
    const lane = Array.isArray(parent?.children) ? parent.children.find((node) =>
      isRecord(node) && node.kind === "step" && node.id === job.workflowKey) : undefined;
    if (!isRecord(lane)) continue;
    replacedLanes.add(lane);
    if (!publicRuns.has(id)) publicRuns.set(id, { ...lane, kind: "subagent", id,
      children: job.mode === "single" ? [{ ...lane, id: "step:0", kind: "step" }] : lane.children });
  }
  function nested(nodes: unknown, depth: number): unknown[] {
    if (!Array.isArray(nodes)) return [];
    const result: unknown[] = [];
    for (const node of nodes) {
      if (--budget < 0 || depth > 32 || !isRecord(node)) { approximate = true; break; }
      // Each disk run is emitted once at the top level, including materialized children.
      if ((node.kind === "subagent" || node.kind === "workflow") && jobs.has(String(node.id))) continue;
      if (replacedLanes.has(node)) continue;
      approximate = true; // Lifecycle files cannot prove the completeness of nested event projections.
      result.push({ ...node, children: nested(node.children, depth + 1) });
    }
    return result;
  }
  const runs: unknown[] = [];
  for (const [id, job] of jobs) {
    if (--budget < 0) { approximate = true; break; }
    const visible = publicRuns.get(id);
    const visibleChildren = Array.isArray(visible?.children) ? visible.children.filter(isRecord) : [];
    const steps = job.steps as unknown[];
    const children: unknown[] = [];
    for (const [offset, raw] of steps.entries()) {
      if (--budget < 0) { approximate = true; break; }
      if (!isRecord(raw) || typeof raw.agent !== "string" || !raw.agent || !STATES.has(String(raw.status))) {
        approximate = true;
        continue;
      }
      const stepId = typeof raw.workflowKey === "string" ? raw.workflowKey
        : typeof raw.runId === "string" ? raw.runId : `step:${offset}`;
      const old = visibleChildren.find((node) => node.id === stepId ||
        ((node.kind === "subagent" || node.kind === "workflow") && node.id === raw.runId));
      if (visible && !old) recovered++;
      // The materialized record, not the coordinator's possibly stale step, owns its agents.
      if (job.mode === "workflow" && typeof raw.runId === "string" && jobs.has(raw.runId)) continue;
      if (raw.children !== undefined) approximate = true;
      if (job.mode === "workflow" && raw.async === true && typeof raw.runId === "string") approximate = true;
      children.push({ id: stepId, kind: "step", state: job.state === "queued" || job.state === "pending" ? "queued" : raw.status, agent: raw.agent,
        children: nested(old?.children, 1) });
    }
    // An empty/malformed agent run is not proof that an agent actually started.
    if (job.mode !== "workflow" && children.length === 0) { approximate = true; continue; }
    if (job.nestedChildren !== undefined) approximate = true;
    runs.push({ id, kind: job.mode === "workflow" ? "workflow" : "subagent", state: job.state, children });
  }
  for (const [id, node] of publicRuns) {
    if (!jobs.has(id)) {
      approximate = true;
      runs.push(...nested([node], 0));
    }
  }
  if (typeof omitted.children !== "number" || omitted.children > recovered) approximate = true;
  const result = countRunningSubagents({ kind: "pi-subagents.async-status-snapshot", version: 1,
    omitted: { runs: 0, children: 0, byteLimitExceeded: false }, runs });
  return { count: result.count, approximate: approximate || result.approximate };
}
