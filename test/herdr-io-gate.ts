import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import type { TestContext } from "node:test";

/** Pause one real status-file open; retain its real validation/read/close side effects. */
export function gateStatusOpen(t: TestContext) {
  let entered!: () => void, release!: () => void, closed!: () => void;
  const waiting = new Promise<void>((r) => { release = r; });
  const started = new Promise<void>((r) => { entered = r; });
  const finished = new Promise<void>((r) => { closed = r; });
  const original = fs.open;
  let gated = false;
  const mock = t.mock.method(fs, "open", async (...args: Parameters<typeof fs.open>) => {
    if (!gated && String(args[0]).endsWith("/wf/status.json")) {
      gated = true; entered(); await waiting;
      const handle = await original(...args);
      const close = handle.close.bind(handle);
      handle.close = async () => { await close(); closed(); };
      return handle;
    }
    return original(...args);
  });
  syncBuiltinESMExports();
  t.after(() => { release(); mock.mock.restore(); syncBuiltinESMExports(); });
  return { started, release, finished };
}
