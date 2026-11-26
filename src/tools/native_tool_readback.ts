import { createHash } from 'crypto';
import type { WebContents } from 'electron';
import { isBrowserToolScope, type BrowserToolId, type BrowserToolScope } from './browser_task_contracts';
import { isNativeToolObservation, type NativeToolObservation, type NativeToolState } from './native_tool_observation';
export interface NativeDocumentWitness { documentId: string; documentGraph: string; mutationEpoch: number }
export interface NativeReadbackRequest { before: BrowserToolScope; actionId: string; commandSha256: string; readDocument: () => Promise<NativeDocumentWitness | undefined>; observationTabId?: string; signal?: AbortSignal }
export function isNativeDocumentWitness(value: unknown): value is NativeDocumentWitness {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as NativeDocumentWitness;
  return Object.keys(v).length === 3 && typeof v.documentId === 'string' && Boolean(v.documentId.trim()) && Buffer.byteLength(v.documentId, 'utf8') <= 256 &&
    !/\p{Cc}|[\uD800-\uDFFF]/u.test(v.documentId) && typeof v.documentGraph === 'string' && /^[a-f0-9]{64}$/.test(v.documentGraph) && Number.isSafeInteger(v.mutationEpoch) && v.mutationEpoch >= 0;
}
interface ReadbackRecord {
  before: BrowserToolScope; actionId: string; digest: string; tool: BrowserToolId; urlSha256: string; document?: NativeDocumentWitness;
  closeTarget?: { id: string; contents: WebContents };
  creation?: Extract<NativeToolState, { kind: 'tab_creation' }>;
  selfClose?: boolean;
  removeFileAbort?: () => void;
  fileReader?: (signal?: AbortSignal) => Promise<Extract<NativeToolState,{kind:'pdf_file'|'page_file'|'clipboard_url'}> | undefined>;
  fileKind?:'pdf_file'|'page_file'|'clipboard_url';
  pageFormat?:Extract<NativeToolState,{kind:'page_file'}>['format'];
  requestId?: number; replaced?: boolean; find?: Extract<NativeToolState, { kind: 'find_result' }>;
  earlyResults: Map<number, Extract<NativeToolState, { kind: 'find_result' }>>; waiters: Set<() => void>;
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const uint = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= 0xffff_ffff;
const sameDocument = (a: NativeDocumentWitness, b: NativeDocumentWitness, epoch: boolean) => a.documentId === b.documentId && a.documentGraph === b.documentGraph && (!epoch || a.mutationEpoch === b.mutationEpoch);
/** One volatile record per physical view; no page text, query, URL or receipt readback cache. */
export class NativeToolReadbackStore {
  private records = new WeakMap<WebContents, ReadbackRecord>();
  private bound = new WeakSet<WebContents>();
  constructor(private readonly host: { contents(scope: BrowserToolScope): WebContents | undefined; isLive(scope: BrowserToolScope, contents: WebContents, tool: BrowserToolId, requestId?: number): boolean; defaultZoom(profileId: string): number; tabs?(scope: BrowserToolScope): Extract<NativeToolState, { kind: 'tabs' }> | undefined; tabTargetState?(scope: BrowserToolScope, id: string, contents: WebContents): 'present' | 'closed' | 'context_changed' }) {}
  record(contents: WebContents, before: BrowserToolScope, actionId: string, digest: string, tool: BrowserToolId, document?: NativeDocumentWitness, closeTarget?: { id: string; contents: WebContents }, creation?: Extract<NativeToolState, { kind: 'tab_creation' }>, selfClose = false): void {
    const prior = this.records.get(contents); prior?.removeFileAbort?.(); prior?.waiters.forEach(wake => wake());
    const record: ReadbackRecord = { before: { ...before }, actionId, digest, tool, urlSha256: hash(contents.getURL()),
      ...(document && isNativeDocumentWitness(document) ? { document: { ...document } } : {}), ...(closeTarget ? { closeTarget: { ...closeTarget } } : {}), ...(creation ? { creation: structuredClone(creation) } : {}), ...(selfClose ? { selfClose: true } : {}), earlyResults: new Map(), waiters: new Set() };
    this.records.set(contents, record);
    if (this.bound.has(contents) || typeof contents.on !== 'function') return;
    this.bound.add(contents);
    contents.on('found-in-page', (_event, result) => {
      const current = this.records.get(contents);
      if (!current || !result || typeof result !== 'object' || !['find', 'find_next'].includes(current.tool) || !uint(result.requestId) || !uint(result.matches) || !uint(result.activeMatchOrdinal) || result.activeMatchOrdinal > result.matches) return;
      const state = { kind: 'find_result' as const, request_id: result.requestId, matches: result.matches, active_match_ordinal: result.activeMatchOrdinal, final_update: result.finalUpdate === true };
      if (current.requestId === result.requestId) { current.find = state; if (state.final_update) current.waiters.forEach(wake => wake()); }
      else if (current.requestId === undefined && current.earlyResults.size < 4) current.earlyResults.set(result.requestId, state);
      else if (current.requestId !== undefined && result.requestId > current.requestId) { current.replaced = true; current.find = undefined; current.waiters.forEach(wake => wake()); }
    });
    contents.once('destroyed', () => { this.records.get(contents)?.removeFileAbort?.(); this.records.get(contents)?.waiters.forEach(wake => wake()); this.records.delete(contents); });
  }
  /** Host-only reader, bound once to the already recorded action. No path or
   * file bytes enter this cache. A replacement action cannot adopt an old reader. */
  setPdfReader(contents:WebContents,actionId:string,digest:string,read:(signal?:AbortSignal)=>Promise<Extract<NativeToolState,{kind:'pdf_file'}>|undefined>,signal?:AbortSignal):boolean{
    return this.setFileReader(contents,actionId,digest,'pdf_file',read,signal);
  }
  setPageReader(contents:WebContents,actionId:string,digest:string,format:Extract<NativeToolState,{kind:'page_file'}>['format'],
    read:(signal?:AbortSignal)=>Promise<Extract<NativeToolState,{kind:'page_file'}>|undefined>,signal?:AbortSignal):boolean{
    if(!['html_only','html_complete','mhtml'].includes(format))return false;
    return this.setFileReader(contents,actionId,digest,'page_file',read,signal,format);
  }
  setClipboardReader(contents:WebContents,actionId:string,digest:string,read:(signal?:AbortSignal)=>Promise<Extract<NativeToolState,{kind:'clipboard_url'}>|undefined>,signal?:AbortSignal):boolean{
    return this.setFileReader(contents,actionId,digest,'clipboard_url',read,signal);
  }
  private setFileReader(contents:WebContents,actionId:string,digest:string,kind:'pdf_file'|'page_file'|'clipboard_url',
    read:(signal?:AbortSignal)=>Promise<Extract<NativeToolState,{kind:'pdf_file'|'page_file'|'clipboard_url'}>|undefined>,signal?:AbortSignal,format?:Extract<NativeToolState,{kind:'page_file'}>['format']):boolean{
    const record=this.records.get(contents),tool=kind==='pdf_file'?'save_pdf':kind==='page_file'?'save_page':'copy_url';
    if(signal?.aborted||!record||record.tool!==tool||record.actionId!==actionId||record.digest!==digest||record.fileReader||typeof read!=='function')return false;
    record.fileReader=read;record.fileKind=kind;record.pageFormat=format;
    if(signal){
      const release=()=>{record.fileReader=undefined;record.removeFileAbort?.();record.removeFileAbort=undefined;if(this.records.get(contents)===record){this.records.delete(contents);record.waiters.forEach(wake=>wake());}};
      record.removeFileAbort=()=>signal.removeEventListener('abort',release);signal.addEventListener('abort',release,{once:true});if(signal.aborted)release();
    }
    return !signal?.aborted;
  }
  private async file(record: ReadbackRecord, signal?: AbortSignal): Promise<NativeToolState> {
    const unavailable:NativeToolState={kind:'unavailable',reason:'not_observable'};
    if(!record.fileReader || signal?.aborted)return unavailable;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,onAbort:(()=>void)|undefined;
    try {
      const stopped=new Promise<undefined>(resolve=>{
        onAbort=()=>{controller.abort();resolve(undefined);};
        timer=setTimeout(onAbort,3000);signal?.addEventListener('abort',onAbort,{once:true});if(signal?.aborted)onAbort();
      });
      const value=await Promise.race([Promise.resolve().then(()=>record.fileReader!(controller.signal)),stopped]);
      if(!controller.signal.aborted && value && value.kind===record.fileKind && (value.kind!=='page_file'||value.format===record.pageFormat) && isNativeToolObservation({schema_version:1,before:record.before,action_id:record.actionId,command_sha256:record.digest,state:value}))return {...value};
      return unavailable;
    }catch{return unavailable;}
    finally{if(timer)clearTimeout(timer);if(onAbort)signal?.removeEventListener('abort',onAbort);controller.abort();}
  }
  setRequest(contents: WebContents, requestId: number): void {
    const record = this.records.get(contents); if (!record || !uint(requestId)) return;
    record.requestId = requestId; record.find = record.earlyResults.get(requestId); record.earlyResults.clear();
  }
  private async document(read: NativeReadbackRequest['readDocument'], signal?: AbortSignal): Promise<NativeDocumentWitness | undefined> {
    if (signal?.aborted) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined, onAbort: (() => void) | undefined;
    try {
      const invalidated = new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 3000); onAbort = () => resolve(undefined); signal?.addEventListener('abort', onAbort, { once: true }); if (signal?.aborted) resolve(undefined); });
      const value = await Promise.race([Promise.resolve().then(read), invalidated]);
      return !signal?.aborted && isNativeDocumentWitness(value) ? { ...value } : undefined;
    } catch { return undefined; }
    finally { if (timer) clearTimeout(timer); if (onAbort) signal?.removeEventListener('abort', onAbort); }
  }
  private async waitFind(record: ReadbackRecord, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || record.find?.final_update || record.waiters.size >= 4) return;
    await new Promise<void>(resolve => {
      let timer: ReturnType<typeof setTimeout>;
      const finish = () => { clearTimeout(timer); record.waiters.delete(finish); signal?.removeEventListener('abort', finish); resolve(); };
      timer = setTimeout(finish, 1000); record.waiters.add(finish); signal?.addEventListener('abort', finish, { once: true }); if (signal?.aborted) finish();
    });
  }
  async observe(input: NativeReadbackRequest): Promise<NativeToolObservation> {
    const before = { ...input.before }, actionId = input.actionId, digest = input.commandSha256, signal = input.signal, read = input.readDocument;
    const packet = (state: NativeToolState): NativeToolObservation => ({ schema_version: 1, before: { ...before }, action_id: actionId, command_sha256: digest, state });
    const unavailable = (reason: Extract<NativeToolState, { kind: 'unavailable' }>['reason']) => packet({ kind: 'unavailable', reason });
    if (!isBrowserToolScope(before) || !isNativeToolObservation(unavailable('not_observable'))) throw new Error('Invalid native readback identity');
    const observationScope = input.observationTabId === undefined ? before : { ...before, tab_id: input.observationTabId };
    if (!isBrowserToolScope(observationScope)) throw new Error('Invalid native observation scope');
    const contents = this.host.contents(observationScope), record = contents && this.records.get(contents);
    if (!contents || !record || record.actionId !== actionId || record.digest !== digest || Object.keys(before).some(key => before[key as keyof BrowserToolScope] !== record.before[key as keyof BrowserToolScope])) return unavailable('request_replaced');
    if (observationScope.tab_id !== before.tab_id && !['tab_activate', 'tab_create'].includes(record.tool) && !(record.tool === 'tab_close' && record.selfClose && record.closeTarget?.id === before.tab_id)) return unavailable('context_changed');
    const live = () => !signal?.aborted && !contents.isDestroyed() && this.records.get(contents) === record && !record.replaced && this.host.isLive(observationScope, contents, record.tool, record.requestId) && hash(contents.getURL()) === record.urlSha256;
    try {
      if (!live()) return unavailable('context_changed');
      if (!record.document) return unavailable('not_observable');
      const first = await this.document(read, signal);
      const find = ['find', 'find_next'].includes(record.tool);
      if (!live() || !first || !record.document || !sameDocument(first, record.document, find || record.tool === 'save_pdf' || record.tool === 'save_page' || record.tool === 'copy_url')) return unavailable('context_changed');
      let state: NativeToolState;
      const targetState = () => record.closeTarget && this.host.tabTargetState?.(observationScope, record.closeTarget.id, record.closeTarget.contents);
      const initialTarget = record.tool === 'tab_close' ? targetState() : undefined;
      if (['zoom_get', 'zoom_set', 'zoom_reset'].includes(record.tool)) state = { kind: 'zoom', factor: contents.getZoomFactor(), default_factor: this.host.defaultZoom(before.profile_id) };
      else if (record.tool === 'tab_close' && record.selfClose) {
        const inventory = this.host.tabs?.(observationScope), target = record.closeTarget;
        state = inventory && target?.id === before.tab_id && ['present', 'closed'].includes(initialTarget ?? '') &&
          inventory.active_tab_id === observationScope.tab_id && inventory.tab_ids.includes(before.tab_id) === (initialTarget === 'present')
          ? { kind: 'tab_self_close', tab_ids: inventory.tab_ids, active_tab_id: observationScope.tab_id, closing_tab_id: before.tab_id }
          : { kind: 'unavailable', reason: 'context_changed' };
      }
      else if (record.tool === 'tab_close') state = !initialTarget || initialTarget === 'context_changed' ? { kind: 'unavailable', reason: 'context_changed' } : this.host.tabs?.(before) ?? { kind: 'unavailable', reason: 'not_observable' };
      else if (record.tool === 'tab_create') {
        const inventory = this.host.tabs?.(observationScope), creation = record.creation;
        state = inventory && creation && inventory.active_tab_id === creation.created_tab_id &&
          inventory.tab_ids.length === creation.tab_ids.length && inventory.tab_ids.every(id => creation.tab_ids.includes(id)) ? structuredClone(creation) : { kind: 'unavailable', reason: 'context_changed' };
      }
      else if (record.tool === 'tab_activate') state = this.host.tabs?.(observationScope) ?? { kind: 'unavailable', reason: 'not_observable' };
      else if (record.tool === 'save_pdf' || record.tool === 'save_page' || record.tool === 'copy_url') state = await this.file(record, signal);
      else if (find) { await this.waitFind(record, signal); state = record.find ? { ...record.find } : { kind: 'unavailable', reason: 'result_pending' }; }
      else state = { kind: 'unavailable', reason: 'not_observable' };
      const last = await this.document(read, signal);
      if (!live() || !last || !sameDocument(first, last, true)) return unavailable('context_changed');
      if (state.kind === 'tab_creation' && JSON.stringify(this.host.tabs?.(observationScope)) !== JSON.stringify({ kind: 'tabs', tab_ids: state.tab_ids, active_tab_id: state.active_tab_id })) return unavailable('context_changed');
      if (state.kind === 'tab_self_close' && (targetState() !== initialTarget || JSON.stringify(this.host.tabs?.(observationScope)) !== JSON.stringify({ kind: 'tabs', tab_ids: state.tab_ids, active_tab_id: state.active_tab_id }))) return unavailable('context_changed');
      if (state.kind === 'tabs' && (targetState() !== initialTarget || JSON.stringify(this.host.tabs?.(observationScope)) !== JSON.stringify(state))) return unavailable('context_changed');
      const result = packet(state); return isNativeToolObservation(result) ? result : unavailable('service_unavailable');
    } catch { return unavailable('service_unavailable'); }
  }
}
