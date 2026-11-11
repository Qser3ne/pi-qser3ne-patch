import { constants } from "node:fs";
import { open, opendir, realpath, type FileHandle } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { countRunningSubagents, isRecord, type ActivityCount } from "./herdr-activity.ts";
import { projectLifecycleActivity } from "./herdr-lifecycle-activity.ts";

const MAX_ENTRIES = 256;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * MAX_FILE_BYTES;
const validId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(id);
const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const descriptorPath = (handle: FileHandle) => `/proc/self/fd/${handle.fd}`;

/** Pin every directory component. O_NOFOLLOW on the final file alone cannot protect its ancestors. */
async function pinRoot(path: string, signal?: AbortSignal): Promise<FileHandle> {
  // Node has no portable openat. Never substitute a check-then-open path on unsupported systems.
  if (process.platform !== "linux") throw new Error("Pinned traversal unavailable");
  const canonical = await realpath(path);
  const segments = canonical.split("/").filter(Boolean);
  if (segments.length > 256) throw new Error("Root depth exceeded");
  let current = await open("/", directoryFlags);
  try {
    for (const segment of segments) {
      signal?.throwIfAborted();
      const previous = current;
      current = await open(`${descriptorPath(previous)}/${segment}`, directoryFlags);
      await previous.close();
    }
    signal?.throwIfAborted();
    return current;
  } catch (error) {
    await current.close();
    throw error;
  }
}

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
  let root: FileHandle;
  try { root = await pinRoot(resolve(options.root ?? defaultRoot()), signal); }
  catch { signal?.throwIfAborted(); return fallback(); }
  try {
    let complete = true;
    let reservedBytes = 0;
    const ids = new Set<string>();
    function add(id: unknown): void {
      if (!validId(id) || (!ids.has(id) && ids.size >= MAX_ENTRIES)) { complete = false; return; }
      ids.add(id);
    }
    if (isRecord(snapshot) && Array.isArray(snapshot.runs)) for (const run of snapshot.runs) {
      if (isRecord(run)) add(run.id);
    }
    try {
      const index = await open(`${descriptorPath(root)}/.active-runs`, directoryFlags);
      try {
        const dir = await opendir(descriptorPath(index));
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
      } finally { await index.close(); }
    } catch {
      signal?.throwIfAborted();
      complete = false;
    }
    const records: unknown[] = [];
    // A workflow's linked children remain candidates across index publication/retirement races.
    for (const id of ids) {
      signal?.throwIfAborted();
      try {
        const directory = await open(`${descriptorPath(root)}/${id}`, directoryFlags);
        let data: unknown;
        try {
          const handle = await open(`${descriptorPath(directory)}/status.json`, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          try {
            signal?.throwIfAborted();
            const stat = await handle.stat();
            if (!stat.isFile() || stat.size > MAX_FILE_BYTES || reservedBytes + stat.size + 1 > MAX_TOTAL_BYTES) throw new Error("Unsafe or oversized status");
            // Reserve before any read: a partial read followed by an error still spends its allowance.
            reservedBytes += stat.size + 1;
            const buffer = Buffer.alloc(stat.size + 1);
            let bytes = 0;
            while (bytes < buffer.length) {
              signal?.throwIfAborted();
              const chunk = await handle.read(buffer, bytes, buffer.length - bytes, bytes);
              if (!chunk.bytesRead) break;
              bytes += chunk.bytesRead;
            }
            const after = await handle.stat();
            if (bytes !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) throw new Error("Status changed during read");
            data = JSON.parse(buffer.subarray(0, bytes).toString("utf8"));
          } finally { await handle.close(); }
        } finally { await directory.close(); }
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
  } finally { await root.close(); }
}
