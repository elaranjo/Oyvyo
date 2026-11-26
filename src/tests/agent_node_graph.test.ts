import { expect, it, vi } from 'vitest';
import { AgentNodeGraphs, nodeInputState, nodePresentationRevision } from '../core/agent_node_graph';
function fixture() {
  const client = {} as never, graphs = new AgentNodeGraphs();
  const read = vi.fn(async (): Promise<unknown> => [[1, 0], [2, 1], [3, 2]]);
  const valid = vi.fn(async () => true);
  return { client, graphs, read, valid };
}
it('keeps only an opaque immutable reference while comparing current identities', async () => {
  const f = fixture(); const ref = await f.graphs.capture(f.client, f.valid, f.read);
  expect(ref).toEqual({ kind: 'agent-node-graph-v1' }); expect(Object.isFrozen(ref)).toBe(true);
  expect(await f.graphs.isCurrent(f.client, ref!)).toBe(true);
});
it.each(['clone', 'reparent', 'reorder', 'new-node', 'scope', 'other-client', 'forged'] as const)('rejects %s without accepting a replacement reference', async mode => {
  const f = fixture(), ref = await f.graphs.capture(f.client, f.valid, f.read);
  if (mode === 'clone') f.read.mockResolvedValue([[1, 0], [2, 1], [4, 2]]);
  if (mode === 'reparent') f.read.mockResolvedValue([[1, 0], [2, 1], [3, 1]]);
  if (mode === 'reorder') f.read.mockResolvedValue([[1, 0], [3, 1], [2, 3]]);
  if (mode === 'new-node') f.read.mockResolvedValue([[1, 0], [2, 1], [3, 2], [4, 3]]);
  if (mode === 'scope') f.valid.mockResolvedValue(false);
  expect(await f.graphs.isCurrent(mode === 'other-client' ? {} as never : f.client, mode === 'forged' ? { ...ref! } : ref!)).toBe(false);
});
it.each([null, [], [[1, 2]], [[1, 0], [1, 1]], [[1, 0], [2, 9]], [[1, 0, 'RAW_VALUE']], [[NaN, 0]]])('rejects malformed or unavailable graph %j', async value => {
  const f = fixture(); f.read.mockResolvedValue(value); expect(await f.graphs.capture(f.client, f.valid, f.read)).toBeUndefined();
});
it('rejects scope loss during read and bounds graph size', async () => {
  const f = fixture(); f.read.mockImplementation(async () => { f.valid.mockResolvedValue(false); return [[1, 0]]; });
  expect(await f.graphs.capture(f.client, f.valid, f.read)).toBeUndefined();
  f.valid.mockResolvedValue(true); f.read.mockResolvedValue(Array.from({ length: 20_001 }, (_, i) => [i + 1, i]));
  expect(await f.graphs.capture(f.client, f.valid, f.read)).toBeUndefined();
});

it('retires the private lease without retaining a usable reference for replay', async () => {
  const f = fixture(), ref = await f.graphs.capture(f.client, f.valid, f.read);
  f.graphs.retire(ref!); f.graphs.retire(ref!);
  f.read.mockClear(); expect(await f.graphs.isCurrent(f.client, ref!)).toBe(false); expect(f.read).not.toHaveBeenCalled();
});

it('rejects an otherwise matching validation that finishes after its lease was retired', async () => {
  const f = fixture(), ref = await f.graphs.capture(f.client, f.valid, f.read);
  let release!: (value: unknown) => void, entered!: () => void;
  const reading = new Promise<void>(resolve => { entered = resolve; });
  f.read.mockImplementationOnce(() => { entered(); return new Promise(resolve => { release = resolve; }); });
  const pending = f.graphs.isCurrent(f.client, ref!); await reading;
  f.graphs.retire(ref!); release([[1, 0], [2, 1], [3, 2]]);
  expect(await pending).toBe(false);
});


it('binds numeric layout to the private graph without retaining raw geometry in the reference', async () => {
  const f = fixture(); f.read.mockResolvedValue([[1, 0, [800, 600, 0, 0]], [2, 1, [20, 20, 100, 50]]]);
  const ref = await f.graphs.capture(f.client, f.valid, f.read);
  expect(ref).toEqual({ kind: 'agent-node-graph-v1' });
  expect(await f.graphs.isCurrent(f.client, ref!)).toBe(true);
  f.read.mockResolvedValue([[1, 0, [800, 600, 0, 0]], [2, 1, [180, 20, 100, 50]]]);
  expect(await f.graphs.isCurrent(f.client, ref!)).toBe(false);
});
it.each(['viewport', 'scroll', 'fragment'] as const)('invalidates %s changes with identical node identities', async mode => {
  const f = fixture(); f.read.mockResolvedValue([[1, 0, [800, 600, 0, 0]], [2, 1, [20, 20, 100, 50]]]);
  const ref = await f.graphs.capture(f.client, f.valid, f.read);
  f.read.mockResolvedValue(mode === 'fragment' ? [[1, 0, [800, 600, 0, 0]], [2, 1, [20, 20, 100, 50, 20, 70, 100, 50]]] :
    [[1, 0, mode === 'viewport' ? [900, 600, 0, 0] : [800, 600, 0, 30]], [2, 1, [20, 20, 100, 50]]]);
  expect(await f.graphs.isCurrent(f.client, ref!)).toBe(false);
});
it.each([null, [0, 0, Infinity, 1], [0, 0, 'sensitive', 1], [1, 2, 3], Array(260).fill(0)])('refuses malformed numeric layout %j', async layout => {
  const f = fixture(); f.read.mockResolvedValue([[1, 0, layout]]);
  expect(await f.graphs.capture(f.client, f.valid, f.read)).toBeUndefined();
});

it.each(['visibility','pointer','opacity','disabled','aria','inert','readonly','stacking'] as const)('invalidates %s input state with unchanged nodes and geometry', async kind => {
  const f=fixture(), state=[1,1,1,1,0,0,0,0,0,2];
  f.read.mockResolvedValue([[1,0,[],[]],[2,1,[20,20,100,50],state]]);
  const ref=await f.graphs.capture(f.client,f.valid,f.read);expect(ref).toBeDefined();
  const next=[...state], index={visibility:1,pointer:3,opacity:2,disabled:5,aria:6,inert:4,readonly:7,stacking:9}[kind];next[index]=next[index]===0?1:0;
  f.read.mockResolvedValue([[1,0,[],[]],[2,1,[20,20,100,50],next]]);
  expect(await f.graphs.isCurrent(f.client,ref!)).toBe(false);
});
it.each([null,[1],Array(11).fill(0),[1,1,Infinity,1,0,0,0,0,1,0],[2,1,1,1,0,0,0,0,1,0],[1,1,1,1,0,0,'private',0,1,0]])('refuses malformed input state %j',async state=>{
  const f=fixture();f.read.mockResolvedValue([[1,0,[],state]]);expect(await f.graphs.capture(f.client,f.valid,f.read)).toBeUndefined();
});
it('reads numeric input state without content, page window APIs or raw CSS in the result',()=>{
  const style=vi.fn(()=>({display:'block',visibility:'visible',opacity:'0.5',pointerEvents:'auto',zIndex:'auto'}));
  vi.stubGlobal('getComputedStyle',style);
  try{
    const element={tagName:'INPUT',readOnly:true,hasAttribute:()=>false,matches:()=>false,getAttribute:()=>null,
      get value(){throw new Error('private value read');},get textContent(){throw new Error('private text read');},get ownerDocument(){throw new Error('page window read');}} as unknown as Element;
    expect(nodeInputState(element)).toEqual([1,1,0.5,1,0,0,0,1,1,0]);expect(style).toHaveBeenCalledWith(element);
    style.mockImplementation(()=>{throw new Error('unavailable style');});expect(nodeInputState(element)).toBeNull();
  }finally{vi.unstubAllGlobals();}
});

function presentationFixture() {
  let properties: Record<string,string>={'clip-path':'none',color:'rgb(0,0,0)'};
  let pseudoContent='none';
  const style=vi.fn((_element:Element,pseudo?:string|null)=>({content:pseudo?pseudoContent:'normal',length:Object.keys(properties).length,
    item:(i:number)=>Object.keys(properties)[i],getPropertyValue:(key:string)=>properties[key]}));
  const element={} as Element,store={presentation:new WeakMap<Element,{css:string;revision:number}>(),presentationUnits:0,nextPresentation:1};
  return {element,store,style,change:(next:Record<string,string>)=>{properties=next;},pseudo:()=>{pseudoContent='"generated"';}};
}
it('compares computed CSS privately and returns only a monotonic numeric revision',()=>{
  const f=presentationFixture();vi.stubGlobal('getComputedStyle',f.style);
  try {
    const first=nodePresentationRevision(f.element,f.store);expect(first).toBe(1);expect(nodePresentationRevision(f.element,f.store)).toBe(first);
    f.change({'clip-path':'inset(100%)',color:'rgb(0,0,0)'});const changed=nodePresentationRevision(f.element,f.store);expect(changed).toBe(2);
    f.change({'clip-path':'none',color:'rgb(0,0,0)'});expect(nodePresentationRevision(f.element,f.store)).toBe(3);
    expect(f.style.mock.calls.every(([element])=>element===f.element)).toBe(true);
  }finally{vi.unstubAllGlobals();}
});
it('includes generated pseudo presentation and arbitrary future computed properties without a CSS allowlist',()=>{
  const f=presentationFixture();vi.stubGlobal('getComputedStyle',f.style);
  try {
    const first=nodePresentationRevision(f.element,f.store);f.pseudo();expect(nodePresentationRevision(f.element,f.store)).not.toBe(first);
    const pseudo=nodePresentationRevision(f.element,f.store);f.change({'new-browser-property':'url(private-source)'});expect(nodePresentationRevision(f.element,f.store)).not.toBe(pseudo);
  }finally{vi.unstubAllGlobals();}
});
it.each(['property-count','per-node','global','unavailable','revision-overflow'] as const)('fails closed on %s presentation limits without recycling revisions',kind=>{
  const f=presentationFixture();vi.stubGlobal('getComputedStyle',f.style);
  try {
    const first=nodePresentationRevision(f.element,f.store);expect(first).toBe(1);
    if(kind==='property-count')f.change(Object.fromEntries(Array.from({length:1025},(_,i)=>['p'+i,'x'])));
    if(kind==='per-node')f.change({huge:'x'.repeat(131073)});
    if(kind==='global'){f.store.presentationUnits=4*1024*1024;f.change({color:'changed'.repeat(100)});}
    if(kind==='unavailable')f.style.mockImplementation(()=>{throw new Error('unavailable');});
    if(kind==='revision-overflow'){f.store.nextPresentation=Number.MAX_SAFE_INTEGER+1;f.change({color:'changed'});}
    expect(nodePresentationRevision(f.element,f.store)).toBeNull();
    if(kind==='global'){
      expect(f.store.presentationUnits).toBe(0);f.change({color:'original'});
      expect(nodePresentationRevision(f.element,f.store)).toBe(2);
    }
  }finally{vi.unstubAllGlobals();}
});
it('invalidates numeric presentation revisions without exporting the private cached CSS',async()=>{
  const f=fixture(),state=[1,1,1,1,0,0,0,0,1,0];f.read.mockResolvedValue([[1,0,[],[],0],[2,1,[20,20,100,50],state,1]]);
  const ref=await f.graphs.capture(f.client,f.valid,f.read);expect(ref).toEqual({kind:'agent-node-graph-v1'});
  f.read.mockResolvedValue([[1,0,[],[],0],[2,1,[20,20,100,50],state,2]]);expect(await f.graphs.isCurrent(f.client,ref!)).toBe(false);
});
it.each([0,-1,1.5,Infinity,'private-css'])('rejects malformed element presentation revision %j',async revision=>{
  const f=fixture();f.read.mockResolvedValue([[1,0,[],[1,1,1,1,0,0,0,0,1,0],revision]]);expect(await f.graphs.capture(f.client,f.valid,f.read)).toBeUndefined();
});
