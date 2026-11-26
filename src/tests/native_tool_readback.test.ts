import { EventEmitter } from 'events';
import type { WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { NativeToolReadbackStore, type NativeDocumentWitness } from '../tools/native_tool_readback';
import vectors from './fixtures/native_tool_observation.v1.json';

function setup() {
  let targetState: 'present' | 'closed' | 'context_changed' = 'closed';
  let tabs: any = { kind: 'tabs', tab_ids: ['native-tab', 'other-tab'], active_tab_id: 'native-tab' };
  let factor = 1.25, url = 'https://example.test/', destroyed = false, live = true;
  const contents = Object.assign(new EventEmitter(), { getURL: () => url, isDestroyed: () => destroyed, getZoomFactor: vi.fn(() => factor) });
  const before = structuredClone(vectors.valid[0].packet.before), actionId = 'action-1', commandSha256 = 'b'.repeat(64);
  const document: NativeDocumentWitness = { documentId: 'host-document', documentGraph: 'c'.repeat(64), mutationEpoch: 0 };
  const store = new NativeToolReadbackStore({ contents: () => contents as unknown as WebContents, isLive: () => live, defaultZoom: () => 1, tabs: () => structuredClone(tabs), tabTargetState: () => targetState });
  const record = (tool: 'copy_url' | 'save_page' | 'save_pdf' | 'zoom_set' | 'find' | 'find_next' | 'find_stop' | 'tab_close' = 'zoom_set', witness: NativeDocumentWitness | undefined = document) => store.record(contents as unknown as WebContents, before, actionId, commandSha256, tool, witness, tool === 'tab_close' ? { id: 'other-tab', contents: contents as unknown as WebContents } : undefined);
  const observe = (readDocument: () => Promise<NativeDocumentWitness | undefined> = async () => ({ ...document }), signal?: AbortSignal) => store.observe({ before, actionId, commandSha256, readDocument, signal });
  return { contents, before, actionId, commandSha256, document, store, record, observe,
    setTargetState: (next: 'present' | 'closed' | 'context_changed') => { targetState = next; }, setTabs: (next: any) => { tabs = next; }, setFactor: (next: number) => { factor = next; }, navigate: () => { url = 'https://foreign.test/'; }, close: () => { destroyed = true; contents.emit('destroyed'); }, invalidate: () => { live = false; } };
}
describe('independent native service readback', () => {
  it('reads the current zoom rather than replaying the operational receipt', async () => {
    const f = setup(); f.record(); f.setFactor(1.75);
    expect(await f.observe()).toMatchObject({ before: f.before, action_id: f.actionId, state: { kind: 'zoom', factor: 1.75, default_factor: 1 } });
    expect(f.contents.getZoomFactor).toHaveBeenCalledTimes(1);
  });
  it('does not treat zoom-only document epoch changes as an old-document readback', async () => {
    const f = setup(); f.record();
    expect((await f.observe(async () => ({ ...f.document, mutationEpoch: 1 }))).state.kind).toBe('zoom');
  });
  it.each(['document', 'graph', 'during-read', 'navigation', 'closed', 'scope', 'authority'])('withholds positive native evidence after %s changes', async mutation => {
    const f = setup(); f.record(); let calls = 0;
    if (mutation === 'closed') f.close();
    if (mutation === 'scope') f.invalidate();
    if (mutation === 'authority') f.record('find_stop');
    const result = await f.observe(async () => {
      calls++; if (mutation === 'navigation') f.navigate();
      return { ...f.document, ...(mutation === 'document' ? { documentId: 'another' } : {}), ...(mutation === 'graph' ? { documentGraph: 'd'.repeat(64) } : {}),
        ...(mutation === 'during-read' && calls > 1 ? { mutationEpoch: 1 } : {}) };
    });
    expect(result.state.kind).toBe('unavailable');
  });
  it('binds find results to Chromium request zero and the unchanged document', async () => {
    const f = setup(); f.record('find');
    f.contents.emit('found-in-page', {}, { requestId: 0, matches: 2, activeMatchOrdinal: 1, finalUpdate: true });
    f.store.setRequest(f.contents as unknown as WebContents, 0);
    expect((await f.observe()).state).toEqual({ kind: 'find_result', request_id: 0, matches: 2, active_match_ordinal: 1, final_update: true });
    expect((await f.observe(async () => ({ ...f.document, mutationEpoch: 1 }))).state.kind).toBe('unavailable');
  });
  it('waits for the matching native final result and never adopts another newer request', async () => {
    const f = setup(); f.record('find'); f.store.setRequest(f.contents as unknown as WebContents, 1);
    const pending = f.observe();
    setTimeout(() => f.contents.emit('found-in-page', {}, { requestId: 1, matches: 3, activeMatchOrdinal: 2, finalUpdate: true }), 0);
    expect((await pending).state).toMatchObject({ kind: 'find_result', matches: 3, active_match_ordinal: 2 });
    f.contents.emit('found-in-page', {}, { requestId: 2, matches: 8, activeMatchOrdinal: 1, finalUpdate: true });
    expect((await f.observe()).state.kind).toBe('unavailable');
  });
  it('cancels a stalled document read and omits private failures from packets', async () => {
    const f = setup(); f.record(); const controller = new AbortController();
    const pending = f.observe(() => new Promise(() => undefined), controller.signal); controller.abort();
    expect((await pending).state.kind).toBe('unavailable');
    const failed = await f.observe(async () => { throw new Error('Private document value'); });
    expect(failed.state.kind).toBe('unavailable'); expect(JSON.stringify(failed)).not.toContain('Private document value');
  });
  it('cannot obtain another action or task readback and does not invent data without a document witness', async () => {
    const f = setup(); f.record();
    for (const changes of [{ actionId: 'foreign' }, { commandSha256: 'c'.repeat(64) }, { before: { ...f.before, task_id: 'another-task' } }]) {
      const result = await f.store.observe({ before: f.before, actionId: f.actionId, commandSha256: f.commandSha256, readDocument: async () => f.document, ...changes });
      expect(result.state.kind).toBe('unavailable');
    }
    f.store.record(f.contents as unknown as WebContents, f.before, f.actionId, f.commandSha256, 'zoom_set');
    expect((await f.observe()).state).toEqual({ kind: 'unavailable', reason: 'not_observable' });
  });
});


describe('native tab inventory readback', () => {
  it('reads current registered tabs after the operation instead of a close receipt', async () => {
    const f = setup(); f.record('tab_close');
    f.setTabs({ kind: 'tabs', tab_ids: ['native-tab'], active_tab_id: 'native-tab' });
    expect((await f.observe()).state).toEqual({ kind: 'tabs', tab_ids: ['native-tab'], active_tab_id: 'native-tab' });
  });
  it('withholds inventory changed during collection', async () => {
    const f = setup(); f.record('tab_close'); let count = 0;
    const packet = await f.observe(async () => { if (++count === 2) f.setTabs({ kind: 'tabs', tab_ids: ['native-tab'], active_tab_id: 'native-tab' }); return f.document; });
    expect(packet.state).toEqual({ kind: 'unavailable', reason: 'context_changed' });
  });
});


it('does not mistake a target moved outside the window for a closed target', async () => {
  const f = setup(); f.record('tab_close');
  f.setTabs({ kind: 'tabs', tab_ids: ['native-tab'], active_tab_id: 'native-tab' });
  f.setTargetState('context_changed');
  expect((await f.observe()).state).toEqual({ kind: 'unavailable', reason: 'context_changed' });
});

it('reads the bound destination view while preserving the dispatched origin identity for tab activation', async () => {
  const before = structuredClone(vectors.valid[0].packet.before), destinationId = 'destination-tab';
  const source = Object.assign(new EventEmitter(), { getURL: () => 'https://example.test/source', isDestroyed: () => false });
  const destination = Object.assign(new EventEmitter(), { getURL: () => 'https://example.test/destination', isDestroyed: () => false });
  const contents = vi.fn(scope => (scope.tab_id === destinationId ? destination : source) as unknown as WebContents);
  const document: NativeDocumentWitness = { documentId: 'destination-document', documentGraph: 'c'.repeat(64), mutationEpoch: 0 };
  const state = { kind: 'tabs' as const, tab_ids: [before.tab_id, destinationId], active_tab_id: destinationId };
  const store = new NativeToolReadbackStore({ contents, isLive: scope => scope.tab_id === destinationId, defaultZoom: () => 1, tabs: () => state });
  store.record(destination as unknown as WebContents, before, 'activate', 'b'.repeat(64), 'tab_activate', document);
  const request = { before, actionId: 'activate', commandSha256: 'b'.repeat(64), observationTabId: destinationId, readDocument: async () => document };
  const readback = await store.observe(request);
  expect(readback.before.tab_id).toBe(before.tab_id); expect(readback.state).toEqual(state);
  expect(contents).toHaveBeenLastCalledWith({ ...before, tab_id: destinationId });
  expect((await store.observe({ ...request, observationTabId: undefined })).state).toEqual({ kind: 'unavailable', reason: 'request_replaced' });
  expect((await store.observe({ ...request, readDocument: async () => ({ ...document, documentId: 'old-source-document' }) })).state.kind).toBe('unavailable');
  store.record(destination as unknown as WebContents, before, 'activate', 'b'.repeat(64), 'zoom_set', document);
  expect((await store.observe(request)).state).toEqual({ kind: 'unavailable', reason: 'context_changed' });
});


it('verifies creation from the current destination inventory and withholds changed or missing creation provenance', async () => {
  const before = structuredClone(vectors.valid[0].packet.before), destinationId = 'created-tab';
  const destination = Object.assign(new EventEmitter(), { getURL: () => 'https://example.test/new', isDestroyed: () => false });
  const document: NativeDocumentWitness = { documentId: 'new-document', documentGraph: 'c'.repeat(64), mutationEpoch: 0 };
  const creation = { kind: 'tab_creation' as const, previous_tab_ids: [before.tab_id], tab_ids: [before.tab_id, destinationId], active_tab_id: destinationId, created_tab_id: destinationId };
  let inventory = { kind: 'tabs' as const, tab_ids: [...creation.tab_ids], active_tab_id: destinationId };
  const store = new NativeToolReadbackStore({ contents: scope => scope.tab_id === destinationId ? destination as unknown as WebContents : undefined,
    isLive: () => true, defaultZoom: () => 1, tabs: () => structuredClone(inventory) });
  store.record(destination as unknown as WebContents, before, 'created', 'b'.repeat(64), 'tab_create', document, undefined, creation);
  creation.previous_tab_ids.push('mutated-caller');
  const request = { before, actionId: 'created', commandSha256: 'b'.repeat(64), observationTabId: destinationId, readDocument: async () => document };
  expect((await store.observe(request)).state).toMatchObject({ kind: 'tab_creation', previous_tab_ids: [before.tab_id], created_tab_id: destinationId });
  inventory = { ...inventory, tab_ids: [...inventory.tab_ids, 'unexpected'] };
  expect((await store.observe(request)).state.kind).toBe('unavailable');
  inventory = { ...inventory, tab_ids: [before.tab_id, destinationId] };
  let reads = 0;
  expect((await store.observe({ ...request, readDocument: async () => { if (++reads === 2) inventory.active_tab_id = before.tab_id; return document; } })).state.kind).toBe('unavailable');
  store.record(destination as unknown as WebContents, before, 'created', 'b'.repeat(64), 'tab_create', document);
  expect((await store.observe(request)).state.kind).toBe('unavailable');
});


it.each(['closed', 'present'] as const)('self-close readback uses the survivor and physical original target (%s)', async targetState => {
  const before = structuredClone(vectors.valid[0].packet.before), survivorId = 'survivor-tab';
  const original = { isDestroyed: () => targetState === 'closed' } as unknown as WebContents;
  const survivor = Object.assign(new EventEmitter(), { getURL: () => 'https://example.test/survivor', isDestroyed: () => false });
  const document: NativeDocumentWitness = { documentId: 'survivor-document', documentGraph: 'c'.repeat(64), mutationEpoch: 0 };
  let state: 'closed' | 'present' | 'context_changed' = targetState;
  let inventory = { kind: 'tabs' as const, tab_ids: targetState === 'closed' ? [survivorId] : [before.tab_id, survivorId], active_tab_id: survivorId };
  const store = new NativeToolReadbackStore({ contents: scope => scope.tab_id === survivorId ? survivor as unknown as WebContents : undefined,
    isLive: () => true, defaultZoom: () => 1, tabs: () => structuredClone(inventory), tabTargetState: () => state });
  const record = (selfClose: boolean) => store.record(survivor as unknown as WebContents, before, 'close-self', 'b'.repeat(64), 'tab_close', document, { id: before.tab_id, contents: original }, undefined, selfClose);
  const request = { before, actionId: 'close-self', commandSha256: 'b'.repeat(64), observationTabId: survivorId, readDocument: async () => document };
  record(true);
  expect((await store.observe(request)).state).toEqual({ kind: 'tab_self_close', tab_ids: inventory.tab_ids, active_tab_id: survivorId, closing_tab_id: before.tab_id });
  inventory = { ...inventory, tab_ids: targetState === 'closed' ? [before.tab_id, survivorId] : [survivorId] };
  expect((await store.observe(request)).state.kind).toBe('unavailable');
  state = 'context_changed'; expect((await store.observe(request)).state.kind).toBe('unavailable');
  record(false); expect((await store.observe(request)).state.kind).toBe('unavailable');
});


describe('action-owned fresh PDF reader',()=>{
 const pdf={kind:'pdf_file' as const,bytes:18946,sha256:'c'.repeat(64)};
 function bind(f:ReturnType<typeof setup>,reader:(signal?:AbortSignal)=>Promise<any>){return f.store.setPdfReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,reader);}
 it('requires a fresh reader for each observation and never adopts cached delivery metadata',async()=>{
  const f=setup();f.record('save_pdf');expect((await f.observe()).state.kind).toBe('unavailable');
  let current=true;const reader=vi.fn(async()=>current?{...pdf}:undefined);expect(bind(f,reader)).toBe(true);
  expect((await f.observe()).state).toEqual(pdf);current=false;expect((await f.observe()).state.kind).toBe('unavailable');expect(reader).toHaveBeenCalledTimes(2);
 });
 it.each(['wrong-action','wrong-digest','wrong-tool','already-bound'])('refuses reader registration for %s',async kind=>{
  const f=setup();f.record(kind==='wrong-tool'?'zoom_set':'save_pdf');const reader=vi.fn(async()=>pdf);
  if(kind==='already-bound')expect(bind(f,async()=>undefined)).toBe(true);
  expect(f.store.setPdfReader(f.contents as unknown as WebContents,kind==='wrong-action'?'other':f.actionId,kind==='wrong-digest'?'d'.repeat(64):f.commandSha256,reader)).toBe(false);
  expect((await f.observe()).state.kind).not.toBe('pdf_file');expect(reader).not.toHaveBeenCalled();
 });
 it.each(['replaced','context','document','cancelled','malformed','throws'])('does not publish PDF evidence after %s during readback',async kind=>{
  const f=setup();f.record('save_pdf');const controller=new AbortController();let epoch=0;
  expect(bind(f,async()=>{
   if(kind==='replaced')f.record('save_pdf');if(kind==='context')f.invalidate();if(kind==='document')epoch++;
   if(kind==='cancelled')controller.abort();if(kind==='malformed')return {...pdf,file_path:'/private/path'};if(kind==='throws')throw new Error('Private PDF path');return pdf;
  })).toBe(true);
  const result=await f.observe(async()=>({...f.document,mutationEpoch:epoch}),controller.signal);
  expect(result.state.kind).toBe('unavailable');expect(JSON.stringify(result)).not.toContain('Private');expect(JSON.stringify(result)).not.toContain('/private/path');
 });
 it('bounds a stalled reader, aborts its signal and drops a late result',async()=>{
  vi.useFakeTimers();try{
   const f=setup();f.record('save_pdf');let signal:AbortSignal|undefined,release!:(value:any)=>void;
   bind(f,s=>{signal=s;return new Promise(resolve=>{release=resolve;});});
   const pending=f.observe();await vi.advanceTimersByTimeAsync(3001);
   expect((await pending).state.kind).toBe('unavailable');expect(signal?.aborted).toBe(true);release(pdf);await Promise.resolve();
   expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
 });
});


describe('PDF reader lifetime follows its task signal',()=>{
 const pdf={kind:'pdf_file' as const,bytes:18946,sha256:'c'.repeat(64)};
 it('releases its private reader at task end and cannot serve the retired action',async()=>{
  const f=setup();f.record('save_pdf');const task=new AbortController(),reader=vi.fn(async()=>pdf);
  expect(f.store.setPdfReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,reader,task.signal)).toBe(true);
  task.abort();expect((await f.observe()).state.kind).toBe('unavailable');expect(reader).not.toHaveBeenCalled();
 });
 it('does not let an old task abort erase a newer action reader',async()=>{
  const f=setup();const old=new AbortController(),current=new AbortController();f.record('save_pdf');
  f.store.setPdfReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,async()=>undefined,old.signal);
  f.record('save_pdf');const reader=vi.fn(async()=>pdf);f.store.setPdfReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,reader,current.signal);
  old.abort();expect((await f.observe()).state).toEqual(pdf);expect(reader).toHaveBeenCalledOnce();current.abort();
 });
 it('rejects registration on an already retired task',()=>{
  const f=setup();f.record('save_pdf');const task=new AbortController();task.abort();
  expect(f.store.setPdfReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,async()=>pdf,task.signal)).toBe(false);
 });
});


describe('action-owned page-file reader',()=>{
 const page={kind:'page_file' as const,format:'html_complete' as const,document_bytes:424,document_sha256:'c'.repeat(64),asset_files:2,asset_bytes:102,bundle_sha256:'d'.repeat(64)};
 const bind=(f:ReturnType<typeof setup>,read:(signal?:AbortSignal)=>Promise<any>,signal?:AbortSignal)=>f.store.setPageReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,'html_complete',read,signal);
 it('requires fresh reader output and preserves the dispatched action identity',async()=>{
  const f=setup();f.record('save_page');expect((await f.observe()).state.kind).toBe('unavailable');let valid=true;
  const read=vi.fn(async()=>valid?{...page}:undefined);expect(bind(f,read)).toBe(true);expect(await f.observe()).toMatchObject({action_id:f.actionId,command_sha256:f.commandSha256,state:page});valid=false;expect((await f.observe()).state.kind).toBe('unavailable');expect(read).toHaveBeenCalledTimes(2);
 });
 it.each(['wrong-action','wrong-digest','wrong-tool','format','duplicate'])('rejects %s page reader registration',async kind=>{
  const f=setup();f.record(kind==='wrong-tool'?'save_pdf':'save_page');const read=vi.fn(async()=>page);
  if(kind==='duplicate')expect(bind(f,async()=>undefined)).toBe(true);
  expect(f.store.setPageReader(f.contents as unknown as WebContents,kind==='wrong-action'?'other':f.actionId,kind==='wrong-digest'?'f'.repeat(64):f.commandSha256,kind==='format'?'pdf' as any:'html_complete',read)).toBe(false);expect((await f.observe()).state.kind).not.toBe('page_file');expect(read).not.toHaveBeenCalled();
 });
 it.each(['pdf-state','different-format','extra-path','document','replaced','cancelled','throws'])('withholds a page reader result after %s',async kind=>{
  const f=setup();f.record('save_page');const controller=new AbortController();let epoch=0;
  bind(f,async()=>{
   if(kind==='pdf-state')return {kind:'pdf_file',bytes:424,sha256:'c'.repeat(64)};
   if(kind==='different-format')return {...page,format:'mhtml',asset_files:0,asset_bytes:0};if(kind==='extra-path')return {...page,file_path:'/private/page'};
   if(kind==='document')epoch++;if(kind==='replaced')f.record('save_page');if(kind==='cancelled')controller.abort();if(kind==='throws')throw new Error('Private file');return page;
  });
  const result=await f.observe(async()=>({...f.document,mutationEpoch:epoch}),controller.signal);expect(result.state.kind).toBe('unavailable');expect(JSON.stringify(result)).not.toContain('/private/');
 });
 it('refuses PDF reader adoption on save_page and page reader adoption on save_pdf',()=>{
  const f=setup();f.record('save_page');expect(f.store.setPdfReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,async()=>({kind:'pdf_file',bytes:424,sha256:'c'.repeat(64)}))).toBe(false);
  f.record('save_pdf');expect(bind(f,async()=>page)).toBe(false);
 });
 it('releases the page reader when its task retires',async()=>{
  const f=setup();f.record('save_page');const task=new AbortController(),read=vi.fn(async()=>page);expect(bind(f,read,task.signal)).toBe(true);task.abort();expect((await f.observe()).state.kind).toBe('unavailable');expect(read).not.toHaveBeenCalled();
 });
});


describe('action-owned clipboard reader',()=>{
 const bind=(f:ReturnType<typeof setup>,read:(signal?:AbortSignal)=>Promise<any>,signal?:AbortSignal)=>f.store.setClipboardReader(f.contents as unknown as WebContents,f.actionId,f.commandSha256,read,signal);
 it('returns fresh equality evidence without ever caching matching state',async()=>{
  const f=setup();f.record('copy_url');let matches=true;const read=vi.fn(async()=>({kind:'clipboard_url',matches}));expect(bind(f,read)).toBe(true);expect((await f.observe()).state).toEqual({kind:'clipboard_url',matches:true});matches=false;expect((await f.observe()).state).toEqual({kind:'clipboard_url',matches:false});expect(read).toHaveBeenCalledTimes(2);
 });
 it.each(['action','digest','tool','duplicate'])('rejects %s reader adoption',kind=>{
  const f=setup();f.record(kind==='tool'?'save_pdf':'copy_url');const read=vi.fn(async()=>({kind:'clipboard_url' as const,matches:true}));if(kind==='duplicate')expect(bind(f,async()=>undefined)).toBe(true);
  expect(f.store.setClipboardReader(f.contents as unknown as WebContents,kind==='action'?'other':f.actionId,kind==='digest'?'d'.repeat(64):f.commandSha256,read)).toBe(false);expect(read).not.toHaveBeenCalled();
 });
 it.each(['document','replacement','abort','closed','private-output','other-kind','throw'])('withholds clipboard evidence after %s',async kind=>{
  const f=setup();f.record('copy_url');let epoch=0;const task=new AbortController();
  const read=vi.fn(async()=>{if(kind==='document')epoch++;if(kind==='replacement')f.record('copy_url');if(kind==='abort')task.abort();if(kind==='closed')f.close();if(kind==='private-output')return {kind:'clipboard_url',matches:true,text:'PRIVATE'};if(kind==='other-kind')return {kind:'pdf_file',bytes:424,sha256:'c'.repeat(64)};if(kind==='throw')throw new Error('PRIVATE');return {kind:'clipboard_url',matches:true};});
  expect(bind(f,read,task.signal)).toBe(true);const result=await f.observe(async()=>({...f.document,mutationEpoch:epoch}));expect(result.state.kind).toBe('unavailable');expect(JSON.stringify(result)).not.toContain('PRIVATE');
 });
});
