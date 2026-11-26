import type { BrowserWindow, WebContents } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import type { WindowContextRegistry } from '../profiles/window_context_registry';
import { taskStorageForProfile } from '../core/operational_checkpoint';
import { isProtectedAuthUrl } from '../security/protected_auth';

export interface RecoveryDestinationTab {
  id:string; windowId?:string; profileId?:string; partition?:string; url:string; closing?:boolean; documentGeneration?:number;
  view:{webContents:WebContents};
}
export interface RecoveryDestinationDependencies {
  tabs:()=>ReadonlyMap<string,RecoveryDestinationTab>;
  activeTab:(windowId:string)=>string|undefined;
  owner:(tabId:string)=>BrowserWindow|null;
  registry:Pick<WindowContextRegistry,'getContextForWindow'|'getContextForSender'|'getWindowLifecycle'>;
  partitionOwned:(contents:WebContents,partition:string)=>boolean;
  interactionSequence:(tabId:string)=>number;
}
export interface RecoveryDestinationLease {
  readonly target:{profile_id:string;window_id:string;tab_id:string};
  readonly origin:string;
  readonly signal:AbortSignal;
  current:()=>boolean;
  release:()=>void;
}
const reservations=new Map<string,symbol>();
function recoveryOrigin(value:string):string|null {
  if(value==='about:blank')return 'about:blank';
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!isProtectedAuthUrl(value)?url.origin:null;}catch{return null;}
}
/** Physical destination only; this neither admits a native task nor touches its journal. */
export function claimRecoveryDestination(context:ProfileContext,window:BrowserWindow,callerCurrent:()=>boolean,deps:RecoveryDestinationDependencies):RecoveryDestinationLease {
  if(taskStorageForProfile(context).kind!=='normal'||context.status!=='active'||window.isDestroyed())throw new Error('Recovery destination unavailable');
  const windowId=`window-${window.id}`,id=deps.activeTab(windowId),tab=id?deps.tabs().get(id):undefined;
  if(!tab)throw new Error('Recovery destination unavailable');
  const contents=tab.view.webContents,lifecycle=deps.registry.getWindowLifecycle(window),generation=tab.documentGeneration,interaction=deps.interactionSequence(tab.id);
  const origin=recoveryOrigin(contents.getURL()),key=JSON.stringify([context.id,context.partition,windowId,tab.id]),token=Symbol();
  if(!origin||!lifecycle||!Number.isSafeInteger(lifecycle.revision)||reservations.has(key)||reservations.size>=32)throw new Error('Recovery destination unavailable');
  let released=false;const controller=new AbortController(),startedAt=Date.now();
  const physical=()=>{
    try{
      const owner=deps.registry.getContextForWindow(window),sender=deps.registry.getContextForSender(contents),now=deps.registry.getWindowLifecycle(window);
      return Boolean(!released&&callerCurrent()&&context.status==='active'&&!window.isDestroyed()&&!contents.isDestroyed()&&!contents.isLoadingMainFrame()&&
        deps.tabs().get(tab.id)===tab&&tab.view.webContents===contents&&!tab.closing&&deps.owner(tab.id)===window&&deps.activeTab(windowId)===tab.id&&
        tab.profileId===context.id&&tab.partition===context.partition&&tab.windowId===windowId&&tab.documentGeneration===generation&&deps.interactionSequence(tab.id)===interaction&&
        owner?.id===context.id&&owner.partition===context.partition&&owner.status==='active'&&sender?.id===context.id&&sender.partition===context.partition&&sender.status==='active'&&
        now?.state==='active'&&now.revision===lifecycle.revision&&now.ownerProfileId===context.id&&now.partition===context.partition&&
        recoveryOrigin(contents.getURL())===origin&&recoveryOrigin(tab.url)===origin&&deps.partitionOwned(contents,context.partition)&&Date.now()>=startedAt&&Date.now()-startedAt<300000);
    }catch{return false;}
  };
  if(!physical())throw new Error('Recovery destination unavailable');
  reservations.set(key,token);
  let timer:ReturnType<typeof setInterval>|undefined;
  const release=()=>{
    if(released)return;released=true;if(timer)clearInterval(timer);if(reservations.get(key)===token)reservations.delete(key);
    contents.removeListener('destroyed',release);contents.removeListener('did-start-navigation',navigation);window.removeListener('close',release);window.removeListener('closed',release);
    controller.abort();
  };
  const navigation=(_event:unknown,_url:string,_inPlace:boolean,mainFrame:boolean)=>{if(mainFrame)release();};
  contents.once('destroyed',release);contents.on('did-start-navigation',navigation);window.once('close',release);window.once('closed',release);
  timer=setInterval(()=>{if(!physical())release();},25);timer.unref?.();
  return {target:Object.freeze({profile_id:context.id,window_id:windowId,tab_id:tab.id}),origin,signal:controller.signal,current:()=>!controller.signal.aborted&&reservations.get(key)===token&&physical(),release};
}
