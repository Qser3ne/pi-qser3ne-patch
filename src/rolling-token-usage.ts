import { join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SnapshotCache } from "../vendor/pi-token-usage/cache.ts";
import { collectUsage } from "../vendor/pi-token-usage/collector.ts";
import { cacheHitRate, recordKey } from "../vendor/pi-token-usage/query.ts";
import { loadUsageSettings, type UsageSettings } from "../vendor/pi-token-usage/remote/settings.ts";
import { queryRemoteUsage } from "../vendor/pi-token-usage/remote/query-client.ts";
import { shanghaiTodayRange } from "../vendor/pi-token-usage/remote/time.ts";
import type { ModelIdentity, UsageReport } from "../vendor/pi-token-usage/types.ts";
function compactCount(value:number):string {
  for(const [size,suffix] of [[1e9,"B"],[1e6,"M"],[1e3,"K"]] as const)if(value>=size)return `${(value/size).toFixed(1)}${suffix}`;
  return String(value);
}
/** Value only: native adapter supplies the label and icon. */
export function formatRollingUsage(report?:UsageReport,failed=false):string {
  if(failed)return "unavailable";if(!report)return "…";const rate=cacheHitRate(report.usage);
  return `${compactCount(report.usage.totalTokens)} CH ${rate===undefined?"—":`${(rate*100).toFixed(1)}%`}`;
}
type Options={
  agentDir:string;collect?:typeof collectUsage;queryRemote?:typeof queryRemoteUsage;
  loadSettings?:(agentDir:string)=>UsageSettings|Promise<UsageSettings>;
  now?:()=>number;setInterval?:typeof setInterval;clearInterval?:typeof clearInterval;setTimeout?:typeof setTimeout;clearTimeout?:typeof clearTimeout;
};
type Owner={ctx:ExtensionContext;models:ModelIdentity[];scope:string;root:string;configuration?:string};
/** Render reads a string only. One local scan / remote query even across replacements. */
export function createRollingUsageController(options:Options) {
  const collect=options.collect??collectUsage,queryRemote=options.queryRemote??queryRemoteUsage,readSettings=options.loadSettings??loadUsageSettings;
  const now=options.now??Date.now,every=options.setInterval??setInterval,cancelEvery=options.clearInterval??clearInterval;
  const later=options.setTimeout??setTimeout,cancelLater=options.clearTimeout??clearTimeout,memoryCache=new SnapshotCache();
  let owner:Owner|undefined,activeContext:ExtensionContext|undefined,onChange:(()=>void)|undefined,text="…",inFlight=false,dirty=false;
  let interval:ReturnType<typeof setInterval>|undefined,debounce:ReturnType<typeof setTimeout>|undefined,active:AbortController|undefined;
  function publish(next:string):void {if(next===text)return;text=next;onChange?.();}
  function select(ctx:ExtensionContext):Owner {
    const scoped=ctx.scopedModels;
    const models=(scoped.length?scoped.map(entry=>entry.model):ctx.modelRegistry.getAvailable()).map(({provider,id})=>({provider,id}));
    return {ctx,models,scope:JSON.stringify(models),root:ctx.sessionManager.getSessionDir()};
  }
  function replace(next:Owner):void {owner=next;dirty=true;publish("…");}
  async function publishCurrent(current:Owner,nextText:string,configuration:string|undefined):Promise<void> {
    if(owner!==current||!activeContext)return;
    let latestConfig:UsageSettings|undefined;
    try {const raw=readSettings(options.agentDir);latestConfig=raw instanceof Promise?await raw:raw;}catch{}
    if(owner!==current||!activeContext)return;
    let latest:Owner;
    try{latest=select(activeContext);}catch{owner=undefined;publish("unavailable");return;}
    if(latest.scope!==current.scope||latest.root!==current.root){replace(latest);return;}
    if(latestConfig===undefined&&configuration===undefined){publish("unavailable");return;}
    if(latestConfig===undefined||configuration===undefined||recordKey(latestConfig)!==configuration){replace(latest);return;}
    publish(nextText);
  }
  async function run():Promise<void> {
    if(!owner)return;if(inFlight){dirty=true;return;}
    const current=owner,controller=new AbortController(),end=now();active=controller;inFlight=true;dirty=false;
    let configuration:string|undefined;
    try{
      const raw=readSettings(options.agentDir),settings=raw instanceof Promise?await raw:raw;
      if(owner!==current||controller.signal.aborted)return;
      configuration=recordKey(settings);
      if(current.configuration!==undefined&&current.configuration!==configuration)publish("…");
      current.configuration=configuration;
      const range=settings.remote?shanghaiTodayRange(end):{start:new Date(end).setHours(0,0,0,0),end,amount:(end-new Date(end).setHours(0,0,0,0))/3600000,unit:"h" as const};
      const report=settings.remote
        ?await queryRemote(settings.remote,{version:1,range,allowedModels:current.models},{agentDir:options.agentDir,signal:controller.signal})
        :await collect({roots:[join(options.agentDir,"sessions"),current.root],cacheDir:join(options.agentDir,"pi-token-usage","cache-v1"),
          range,memoryCache,allowedModels:current.models});
      await publishCurrent(current,formatRollingUsage(report),configuration);
    }catch{await publishCurrent(current,"unavailable",configuration);}
    finally{if(active===controller)active=undefined;inFlight=false;if(dirty&&owner)void run();}
  }
  function refresh(ctx:ExtensionContext,immediate=false):void {
    if(!activeContext||ctx.mode!=="tui"||!ctx.hasUI)return;activeContext=ctx;
    try{
      const next=select(ctx);
      if(!owner||ctx.sessionManager!==owner.ctx.sessionManager||next.scope!==owner.scope||next.root!==owner.root){active?.abort();owner=next;publish("…");}
      else owner.ctx=ctx;
    }catch{active?.abort();owner=undefined;publish("unavailable");return;}
    if(inFlight){dirty=true;return;}
    if(immediate){if(debounce)cancelLater(debounce);debounce=undefined;void run();return;}
    if(debounce)return;debounce=later(()=>{debounce=undefined;void run();},250);debounce.unref?.();
  }
  function dispose():void {
    if(interval)cancelEvery(interval);if(debounce)cancelLater(debounce);active?.abort();
    interval=debounce=undefined;owner=undefined;activeContext=undefined;onChange=undefined;dirty=false;text="…";
  }
  return {getText:()=>text,refresh,start(ctx:ExtensionContext,changed:()=>void):void {
    dispose();if(ctx.mode!=="tui"||!ctx.hasUI)return;onChange=changed;activeContext=ctx;
    interval=every(()=>{if(activeContext)refresh(activeContext,true);},60000);interval.unref?.();
    try{owner=select(ctx);}catch{publish("unavailable");return;}void run();
  },dispose};
}
