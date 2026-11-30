import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

test("pure collector files match the unmodified pinned snapshot without a sibling runtime dependency", () => {
  const vendor = join(root, "vendor/pi-token-usage");
  const provenance = JSON.parse(readFileSync(join(vendor, "upstream.json"), "utf8"));
  assert.equal(provenance.commit, "295bfb579ff4d159683f6400cffdeb683c461b54");
  assert.equal(readdirSync(vendor).includes("index.ts"), false);
  for (const [file, expected] of Object.entries(provenance.sha256)) {
    assert.equal(hash(readFileSync(join(vendor, file), "utf8")), expected, file);
  }
});
