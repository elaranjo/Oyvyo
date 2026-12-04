import type {NativeExportLease} from './native_export_capture';
import { redactAgentUrl } from '../security/agent_context_privacy';
export interface NativePageShareMenu<Owner extends object=object> {popup:(options:{window:Owner;callback:()=>void})=>void;closePopup:(window:Owner)=>void}
export type NativePageShareResult={state:'unavailable'|'closed_unconfirmed'|'context_changed';menuOpened:boolean;menuClosed:boolean;deliveryConfirmed:false};
export function nativePageShareAvailable(platform:string,constructor:unknown):boolean{return platform==='darwin'&&typeof constructor==='function';}
function validUrl(value:unknown):value is string{
  if(typeof value!=='string'||!value||Buffer.byteLength(value)>8192||/[\p{Cc}\uD800-\uDFFF]/u.test(value)||redactAgentUrl(value)!==value)return false;
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&Boolean(url.hostname)&&!url.username&&!url.password&&url.hostname!=='redacted.invalid';}catch{return false;}
}
/** The OS menu only acknowledges closure, never destination or delivery. This
 * service cannot issue a delivery receipt, even after an apparently normal close. */
export async function openNativePageShare<Owner extends object>(url:string,owner:Owner,create:(url:string)=>NativePageShareMenu<Owner>,lease:NativeExportLease,assertBeforeDispatch?:()=>void):Promise<NativePageShareResult>{
  const result=(state:NativePageShareResult['state'],menuOpened=false,menuClosed=false):NativePageShareResult=>({state,menuOpened,menuClosed,deliveryConfirmed:false});
  if(!validUrl(url)||!owner||!await lease.current())return result('context_changed');
  // Keep the last guard in this continuation: returning true through another
  // async helper would introduce a fresh microtask gap before native dispatch.
  const assertLive=()=>{lease.assertCurrent();if(lease.signal.aborted)throw new Error('Native share retired');assertBeforeDispatch?.();};
  try{assertLive();}catch{return result('context_changed');}
  let menu:NativePageShareMenu<Owner>;
  try{menu=create(url);if(typeof menu?.popup!=='function'||typeof menu?.closePopup!=='function')return result('unavailable');}catch{return result('unavailable');}
  let shown=false,closed=false,closeRequested=false,resolveClosed!:()=>void;
  const closure=new Promise<void>(resolve=>{resolveClosed=resolve;});
  const close=()=>{if(shown&&!closed&&!closeRequested){closeRequested=true;menu.closePopup(owner);}};
  lease.onRetire(async()=>{try{close();}catch{/* The native callback still owns settlement. */}});
  if(!await lease.current())return result('context_changed');
  try{assertLive();}catch{return result('context_changed');}
  let popupFailed=false;shown=true;
  try{menu.popup({window:owner,callback:()=>{closed=true;resolveClosed();}});}
  catch{
    popupFailed=true;try{close();}catch{/* Preserve native ownership until callback. */}
    // Exceptional popup state has a bounded public caller, but no fabricated
    // native settlement. A normal human menu interaction has no timer budget.
    try{lease.beginNative();}catch{/* Already retired by source/lifecycle. */}
  }
  await closure;
  if(!await lease.current())return result('context_changed',shown,closed);
  try{assertLive();}catch{return result('context_changed',shown,closed);}
  return result(popupFailed?'unavailable':'closed_unconfirmed',shown,closed);
}
