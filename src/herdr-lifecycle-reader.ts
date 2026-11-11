import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { countRunningSubagents, isRecord, type ActivityCount } from "./herdr-activity.ts";
import { projectLifecycleActivity } from "./herdr-lifecycle-activity.ts";

const MAX_ENTRIES = 256;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * MAX_FILE_BYTES;
const validId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(id);

/** Match the v0.84 user-scoped temp convention without importing private package modules. */
function defaultRoot(): string {
  const configured = process.env.PI_SUBAGENTS_TEMP_ROOT?.trim();
  if (configured) return join(resolve(configured), "async-subagent-runs");
  const segment = (value: string) => value.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
  let scope: string;
  if (typeof process.getuid === "function") scope = `uid-${process.getuid()}`;
  else {
    let username = process.env.USERNAME || process.env.USER || process.env.LOGNAME;
    try { username ||= userInfo().username; } catch { /* Fall through to home scope. */ }
    scope = username ? `user-${segment(username)}` : `home-${segment(process.env.USERPROFILE || process.env.HOME || homedir())}`;
  }
  return join(tmpdir(), `pi-subagents-${scope}`, "async-subagent-runs");
}

/** Bounded, observational v3 reader. Neither indexes nor file timestamps prove agent liveness. */
export async function readLifecycleActivity(snapshot: unknown, options: {
  sessionIds: readonly string[]; root?: string; signal?: AbortSignal;
}): Promise<ActivityCount> {
  const { signal } = options;
  signal?.throwIfAborted();
  const fallback = () => ({ ...countRunningSubagents(snapshot), approximate: true });
  const owners = new Set(options.sessionIds.filter((id) => typeof id === "string" && id.length > 0));
  if (!owners.size) return fallback();
  let root: string;
  try { root = await realpath(resolve(options.root ?? defaultRoot())); }
  catch { signal?.throwIfAborted(); return fallback(); }
  let complete = true;
  let totalBytes = 0;
  const ids = new Set<string>();
  function add(id: unknown): void {
    if (!validId(id) || ids.size >= MAX_ENTRIES) { complete = false; return; }
    ids.add(id);
  }
  if (isRecord(snapshot) && Array.isArray(snapshot.runs)) for (const run of snapshot.runs) {
    if (isRecord(run)) add(run.id);
  }
  try {
    // Canonicalize the explicitly trusted root once (e.g. macOS /tmp); descendants cannot escape it.
    if (!(await lstat(root)).isDirectory() || await realpath(root) !== root) return fallback();
    const index = join(root, ".active-runs");
    if (!(await lstat(index)).isDirectory() || await realpath(index) !== index) throw new Error("Unsafe index");
    const dir = await opendir(index);
    let entries = 0;
    try {
      for await (const entry of dir) {
        signal?.throwIfAborted();
        if (++entries > MAX_ENTRIES) { complete = false; break; }
        if (entry.name === "tool-calls" && entry.isDirectory()) continue;
        if (!entry.isFile()) { complete = false; continue; }
        add(entry.name);
      }
    } finally { await dir.close().catch(() => {}); }
  } catch {
    signal?.throwIfAborted();
    complete = false;
  }
  const records: unknown[] = [];
  // A workflow's linked children are included even if an index entry races publication/retirement.
  for (const id of ids) {
    signal?.throwIfAborted();
    const directory = join(root, id);
    const file = join(directory, "status.json");
    try {
      if (!(await lstat(directory)).isDirectory() || await realpath(directory) !== directory) throw new Error("Unsafe run directory");
      const before = await lstat(file);
      if (!before.isFile() || before.size > MAX_FILE_BYTES || totalBytes + before.size + 1 > MAX_TOTAL_BYTES) throw new Error("Unsafe or oversized status");
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let data: unknown;
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.ino !== before.ino || stat.dev !== before.dev || stat.size !== before.size
          || await realpath(file) !== file) throw new Error("Status changed before read");
        const buffer = Buffer.alloc(stat.size + 1);
        let bytes = 0;
        while (bytes < buffer.length) {
          signal?.throwIfAborted();
          const chunk = await handle.read(buffer, bytes, buffer.length - bytes, bytes);
          if (!chunk.bytesRead) break;
          bytes += chunk.bytesRead;
        }
        totalBytes += bytes;
        const after = await handle.stat();
        if (bytes !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs
          || after.ctimeMs !== stat.ctimeMs || await realpath(directory) !== directory) throw new Error("Status changed during read");
        data = JSON.parse(buffer.subarray(0, bytes).toString("utf8"));
      } finally { await handle.close(); }
      signal?.throwIfAborted();
      if (!isRecord(data) || data.runId !== id || typeof data.sessionId !== "string") throw new Error("Unsupported lifecycle record");
      // 0.84 workflow coordinators omit the version field; native child artifacts carry v3.
      if (data.lifecycleArtifactVersion !== 3 && !(data.lifecycleArtifactVersion === undefined && data.mode === "workflow")) throw new Error("Unsupported lifecycle version");
      if (!owners.has(data.sessionId)) continue;
      records.push({ ...data, lifecycleArtifactVersion: 3 });
      if (data.mode === "workflow" && Array.isArray(data.steps)) {
        for (const step of data.steps.slice(0, 4096)) {
          if (isRecord(step) && step.async === true && typeof step.runId === "string") add(step.runId);
        }
        if (data.steps.length > 4096) complete = false;
      }
    } catch {
      signal?.throwIfAborted();
      complete = false;
    }
  }
  signal?.throwIfAborted();
  return projectLifecycleActivity(snapshot, records, complete);
}
