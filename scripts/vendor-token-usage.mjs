// Fixed, side-effect-free collector/query graph. Never vendor the upload runtime.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("..",import.meta.url));
const working=process.argv.includes("--working-tree"),args=process.argv.slice(2).filter(v=>v!=="--working-tree");
assert.ok(args.length<=2&&!args.some(a=>a.startsWith("--")),"usage: vendor-token-usage.mjs [--working-tree] [source] [target]");
const source=args[0]??join(root,"../pi-token-usage"),target=args[1]??join(root,"vendor/pi-token-usage");
const pinned="5c5d148ba2ddd801f23d9074d5b49691d2752b21";
const files=["cache.ts","collector.ts","scanner.ts","memory-cache.ts","query.ts","reader.ts","subagents.ts","types.ts",
  "remote/protocol.ts","remote/settings.ts","remote/time.ts","remote/transport.ts","remote/query-client.ts"];
const hashes={},contents=new Map();
for(const file of files){
  const code=working?readFileSync(join(source,"src",file),"utf8"):
    execFileSync("git",["-C",source,"show",pinned+":src/"+file],{encoding:"utf8"});
  if(!working)assert.equal(readFileSync(join(source,"src",file),"utf8"),code,"source drift: "+file);
  contents.set(file,code);hashes[file]=createHash("sha256").update(code).digest("hex");
}
// Validate everything before touching the target.
for(const [file,code] of contents){mkdirSync(dirname(join(target,file)),{recursive:true});writeFileSync(join(target,file),code);}
const provenance={repository:"https://github.com/Qser3ne/pi-token-usage",commit:working?null:pinned,...(working?{snapshot:"development"}:{}),sha256:hashes};
writeFileSync(join(target,"upstream.json"),JSON.stringify(provenance,null,2)+"\n");
console.log(working?"Vendored development snapshot (not for publication)":"Vendored pinned snapshot "+pinned);
