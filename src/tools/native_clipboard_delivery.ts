import {redactAgentUrl} from '../security/agent_context_privacy';
export interface NativeClipboard {writeText:(text:string)=>void|Promise<void>;readText:()=>string|Promise<string>}
export type ClipboardDelivery={status:'copied'}|{status:'unconfirmed';written:boolean};
const witnesses=new WeakMap<object,{url:string;clipboard:NativeClipboard}>();
/** Only public HTTP URLs selected by the trusted page service are copyable.
 * Never sanitize and silently copy a different URL. */
export function isCopyableNativeUrl(value:unknown):value is string{
  if(typeof value!=='string'||!value||Buffer.byteLength(value)>8192||/[\p{Cc}\uD800-\uDFFF]/u.test(value)||redactAgentUrl(value)!==value)return false;
  try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&Boolean(url.hostname)&&!url.username&&!url.password&&url.hostname!=='redacted.invalid';}catch{return false;}
}
/** Native clipboard APIs may settle asynchronously. The caller retains the
 * operation lease until settlement; no prior clipboard contents escape. */
export async function copyVerifiedNativeUrl(url:string,clipboard:NativeClipboard,isCurrent:()=>boolean|Promise<boolean>,sourcePolicy:'public'|'manual'='public',assertBeforeWrite?:()=>void):Promise<ClipboardDelivery>{
  let written=false;
  try{
    if((sourcePolicy!=='public'&&sourcePolicy!=='manual')||typeof url!=='string'||!url||Buffer.byteLength(url)>8192||/[\p{Cc}\uD800-\uDFFF]/u.test(url)||(sourcePolicy==='public'&&!isCopyableNativeUrl(url))||typeof clipboard?.writeText!=='function'||typeof clipboard?.readText!=='function'||!await isCurrent())return {status:'unconfirmed',written};
    // No await between this owning lease/source check and the native write.
    // Async policy checks alone leave a microtask gap for retirement.
    assertBeforeWrite?.();
    written=true;await clipboard.writeText(url);
    if(!await isCurrent())return {status:'unconfirmed',written};
    if(await clipboard.readText()!==url||!await isCurrent())return {status:'unconfirmed',written};
    // Re-read after the asynchronous source check, without persisting content.
    if(await clipboard.readText()!==url||!await isCurrent())return {status:'unconfirmed',written};
    const receipt:ClipboardDelivery={status:'copied'};witnesses.set(receipt,{url,clipboard});return receipt;
  }catch{return {status:'unconfirmed',written};}
}
/** Original host identity only. A new read, never a cached write receipt. */
export async function readVerifiedNativeClipboard(receipt:ClipboardDelivery,isCurrent:()=>boolean|Promise<boolean>):Promise<{kind:'clipboard_url';matches:boolean}|undefined>{
  if(!receipt||typeof receipt!=='object')return undefined;
  const witness=witnesses.get(receipt);if(!witness||Object.keys(receipt).length!==1||receipt.status!=='copied')return undefined;
  try{
    if(!await isCurrent())return undefined;
    const matches=await witness.clipboard.readText()===witness.url;
    if(!await isCurrent())return undefined;
    const again=await witness.clipboard.readText()===witness.url;if(!await isCurrent())return undefined;return {kind:'clipboard_url',matches:matches&&again};
  }catch{return undefined;}
}
