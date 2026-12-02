import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
const root = fileURLToPath(new URL("..", import.meta.url));
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

test("pure collector/query modules match the full-SHA pinned snapshot without runtime siblings", () => {
  const vendor = join(root, "vendor/pi-token-usage");
  const provenance = JSON.parse(readFileSync(join(vendor, "upstream.json"), "utf8"));
  assert.match(provenance.commit,/^[a-f0-9]{40}$/);
  assert.equal(provenance.snapshot,undefined);
  assert.deepEqual(Object.keys(provenance.sha256).sort(),['cache.ts','collector.ts','scanner.ts','memory-cache.ts','query.ts','reader.ts','subagents.ts','types.ts',
    'remote/protocol.ts','remote/settings.ts','remote/time.ts','remote/transport.ts','remote/query-client.ts'].sort());
  assert.equal(readdirSync(vendor).includes("index.ts"), false);
  for (const [file, expected] of Object.entries(provenance.sha256)) {
    const text=readFileSync(join(vendor,file),'utf8');
    assert.equal(hash(text),expected,file);
    assert.doesNotMatch(text,/(?:from\s*|import\()\s*["']node:sqlite/);
    assert.doesNotMatch(text,/from ["'][^"']*(?:client-state|uploader|runtime|server)\.[cm]?ts["']/);
  }
});
