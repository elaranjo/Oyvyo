/** Private wire data, never execution authority. The native actor owns binding. */
export const TYPED_EFFECT_CAPABILITY = 'agent.typed-effect-expectation.v1';
export type TextValue = {kind:'public';text:string}|{kind:'protected_reference';reference_id:string};
export type NativePredicate = {kind:'clipboard_matches';matches:boolean}|{kind:'file_delivered';delivered:boolean}|{kind:'zoom_equals';factor:number}|{kind:'find_matches';minimum:number}|{kind:'active_match';ordinal:number}|{kind:'tab_present'|'tab_active'|'tab_absent';tab_id:string};
export type TypedEffectProposal = {schema_version:1;subject:{kind:'document'}|{kind:'control';target_id:number}|{kind:'native_resource';resource_id:string};predicate:
  {kind:'text_appears';value:TextValue}|{kind:'navigation_matches';url:string}|{kind:'control_property_equals';property:'visible'|'enabled'|'expanded'|'checked'|'selected'|'value'|'text';value:{kind:'boolean';value:boolean}|{kind:'text';value:TextValue}}|{kind:'native_state';state:NativePredicate}};
export interface TypedEffectContext {task_id:string;profile_id:string;tab_id:string;window_id:string;objective_revision:number;before_generation:number;before_fingerprint:string}
export interface BoundEffectExpectation {schema_version:1;context:TypedEffectContext;action_id:string;proposal:TypedEffectProposal;requires_private_reference:boolean}
type RecordValue=Record<string,unknown>;
function object(value:unknown,keys:readonly string[]):value is RecordValue{return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key)));}
const identifier=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=160&&!/[^A-Za-z0-9_.:-]/.test(v);
const integer=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=max;
const scalar=(v:unknown):v is string=>typeof v==='string'&&Buffer.from(v).toString('utf8')===v;
const control=(value:string,allowWhitespace=false):boolean=>Array.from(value).some(char=>{const point=char.codePointAt(0)!;return (point<32||(point>=127&&point<=159))&&!(allowWhitespace&&['\n','\r','\t'].includes(char));});
function text(value:unknown,empty:boolean):value is TextValue{
  if(object(value,['kind','reference_id'])&&value.kind==='protected_reference')return identifier(value.reference_id)||(typeof value.reference_id==='string'&&/^\[private-input:v1:[a-f0-9]{32}\]$/.test(value.reference_id));
  return object(value,['kind','text'])&&value.kind==='public'&&scalar(value.text)&&(empty||!/^\p{White_Space}*$/u.test(value.text))&&Array.from(value.text).length<=240&&!control(value.text,true);
}
function native(value:unknown):value is NativePredicate{
  if(!value||typeof value!=='object')return false;const row=value as RecordValue;
  switch(row.kind){
    case 'clipboard_matches':return object(row,['kind','matches'])&&typeof row.matches==='boolean';
    case 'file_delivered':return object(row,['kind','delivered'])&&typeof row.delivered==='boolean';
    case 'zoom_equals':return object(row,['kind','factor'])&&typeof row.factor==='number'&&Number.isFinite(row.factor)&&row.factor>=.25&&row.factor<=5;
    case 'find_matches':return object(row,['kind','minimum'])&&integer(row.minimum,0,1_000_000);
    case 'active_match':return object(row,['kind','ordinal'])&&integer(row.ordinal,0,1_000_000);
    case 'tab_present':case 'tab_active':case 'tab_absent':return object(row,['kind','tab_id'])&&identifier(row.tab_id);
    default:return false;
  }
}
export function isTypedEffectProposal(value:unknown):value is TypedEffectProposal{
  if(!object(value,['schema_version','subject','predicate'])||value.schema_version!==1)return false;
  let bytes:number;try{bytes=Buffer.byteLength(JSON.stringify(value));}catch{return false;}if(bytes>4096)return false;
  const subject=value.subject,predicate=value.predicate;if(!subject||typeof subject!=='object'||!predicate||typeof predicate!=='object')return false;
  const s=subject as RecordValue,p=predicate as RecordValue;
  if(object(s,['kind'])&&s.kind==='document'){
    if(object(p,['kind','value'])&&p.kind==='text_appears')return text(p.value,false);
    if(object(p,['kind','url'])&&p.kind==='navigation_matches'&&scalar(p.url)&&Buffer.byteLength(p.url)<=2048&&!control(p.url)){
      try{const url=new URL(p.url);return ['http:','https:'].includes(url.protocol)&&Boolean(url.hostname)&&!url.username&&!url.password;}catch{return false;}
    }return false;
  }
  if(object(s,['kind','target_id'])&&s.kind==='control'&&integer(s.target_id,0,0xffff_ffff)&&object(p,['kind','property','value'])&&p.kind==='control_property_equals'){
    if(typeof p.property==='string'&&['visible','enabled','expanded','checked','selected'].includes(p.property))return object(p.value,['kind','value'])&&p.value.kind==='boolean'&&typeof p.value.value==='boolean';
    return typeof p.property==='string'&&['value','text'].includes(p.property)&&object(p.value,['kind','value'])&&p.value.kind==='text'&&text(p.value.value,true);
  }
  return object(s,['kind','resource_id'])&&s.kind==='native_resource'&&identifier(s.resource_id)&&object(p,['kind','state'])&&p.kind==='native_state'&&native(p.state);
}
/** expected is host-owned request/session metadata, never taken from this receipt. */
export function validateBoundEffectExpectation(value:unknown,expected:TypedEffectContext&{action_id:string}):BoundEffectExpectation{
  const invalid=():never=>{throw new Error('Invalid or stale typed effect expectation');};
  if(!object(value,['schema_version','context','action_id','proposal','requires_private_reference'])||value.schema_version!==1||!identifier(value.action_id)||value.action_id!==expected.action_id||!isTypedEffectProposal(value.proposal)||typeof value.requires_private_reference!=='boolean')return invalid();
  const keys=['task_id','profile_id','tab_id','window_id','objective_revision','before_generation','before_fingerprint']as const;
  const context=value.context;if(!object(context,keys)||!['task_id','profile_id','tab_id','window_id'].every(key=>identifier(context[key]))||!integer(context.objective_revision,1)||!integer(context.before_generation,1)||typeof context.before_fingerprint!=='string'||context.before_fingerprint.length!==64||!/^[a-f0-9]{64}$/.test(context.before_fingerprint)||!keys.every(key=>context[key]===expected[key]))return invalid();
  const p=value.proposal.predicate;const reference=p.kind==='text_appears'?p.value:p.kind==='control_property_equals'&&p.value.kind==='text'?p.value.value:undefined;
  if(value.requires_private_reference!==(reference?.kind==='protected_reference'))return invalid();
  // Return an owned copy; later mutation of a decoded payload cannot retarget it.
  return structuredClone(value)as unknown as BoundEffectExpectation;
}

/** Non-authoritative model context. Private handles stay in the native owner. */
export function typedEffectAssessmentContext(proposal: TypedEffectProposal): string {
  return JSON.stringify(proposal, (key, value: unknown) =>
    key === 'reference_id' || key === 'resource_id' ? '[withheld]' : value);
}

/** Public search terms only; a protected reference is not observable text. */
export function typedEffectPublicSearchTerms(proposal?: TypedEffectProposal): string {
  const predicate = proposal?.predicate;
  if (!predicate) return '';
  if (predicate.kind === 'navigation_matches') return predicate.url;
  if (predicate.kind === 'text_appears') return predicate.value.kind === 'public' ? predicate.value.text : '';
  if (predicate.kind === 'control_property_equals' && predicate.value.kind === 'text')
    return predicate.value.value.kind === 'public' ? predicate.value.value.text : '';
  return '';
}
