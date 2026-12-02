import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
test('explicit working-tree generator is reproducible from only its fixed module list',t=>{
  const repo=fileURLToPath(new URL('..',import.meta.url)),root=mkdtempSync(join(tmpdir(),'token-vendor-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const manifest=JSON.parse(readFileSync(join(repo,'vendor/pi-token-usage/upstream.json'),'utf8'));
  for(const file of Object.keys(manifest.sha256)){const dest=join(root,'source/src',file);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,readFileSync(join(repo,'vendor/pi-token-usage',file)));}
  execFileSync(process.execPath,[join(repo,'scripts/vendor-token-usage.mjs'),'--working-tree',join(root,'source'),join(root,'output')]);
  assert.deepEqual(JSON.parse(readFileSync(join(root,'output/upstream.json'),'utf8')),{repository:manifest.repository,commit:null,snapshot:'development',sha256:manifest.sha256});
});
test('default pinned generator is reproducible and refuses source drift before touching its target',t=>{
  const repo=fileURLToPath(new URL('..',import.meta.url)),root=mkdtempSync(join(tmpdir(),'token-pin-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const source=join(root,'source'),target=join(root,'output'),script=join(root,'generator.mjs');
  const manifest=JSON.parse(readFileSync(join(repo,'vendor/pi-token-usage/upstream.json'),'utf8'));
  for(const file of Object.keys(manifest.sha256)){const dest=join(source,'src',file);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,readFileSync(join(repo,'vendor/pi-token-usage',file)));}
  execFileSync('git',['init','--quiet',source]);
  execFileSync('git',['-C',source,'add','src']);
  execFileSync('git',['-C',source,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--quiet','-m','fixture']);
  const commit=execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const original=readFileSync(join(repo,'scripts/vendor-token-usage.mjs'),'utf8');
  const injected=original.replace(/const pinned="[a-f0-9]{40}";/,`const pinned="${commit}";`);
  assert.notEqual(injected,original);writeFileSync(script,injected);
  execFileSync(process.execPath,[script,source,target],{stdio:['ignore','pipe','pipe']});
  assert.deepEqual(JSON.parse(readFileSync(join(target,'upstream.json'),'utf8')),{repository:manifest.repository,commit,sha256:manifest.sha256});
  // An invalid source must not overwrite even a deliberately different old target.
  writeFileSync(join(target,'cache.ts'),'KEEP_EXISTING_TARGET');
  const files=[...Object.keys(manifest.sha256),'upstream.json'],before=files.map(file=>readFileSync(join(target,file),'utf8'));
  appendFileSync(join(source,'src/remote/query-client.ts'),'\n// source drift\n');
  assert.throws(()=>execFileSync(process.execPath,[script,source,target],{stdio:['ignore','pipe','pipe']}));
  assert.deepEqual(files.map(file=>readFileSync(join(target,file),'utf8')),before);
});
