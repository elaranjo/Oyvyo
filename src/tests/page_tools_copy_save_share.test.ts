import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockClipboard, mockDialog, mockPageDelivery } = vi.hoisted(() => ({
  mockPageDelivery: vi.fn(),
  mockClipboard: {
    writeText: vi.fn(),
    readText: vi.fn<()=>string|Promise<string>>(() => ''),
  },
  mockDialog: {
    showSaveDialog: vi.fn(),
  },
}));

vi.mock('electron', () => ({
  clipboard: mockClipboard,
  dialog: mockDialog,
  app: {
    getPath: vi.fn(() => '/tmp/fake-user-data'),
    isReady: vi.fn(() => true),
  },
  safeStorage: {
    isAsyncEncryptionAvailable: vi.fn(async () => false),
    encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
    decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
  },
}));

vi.mock('../tools/native_page_delivery',async importOriginal=>({...await importOriginal<typeof import('../tools/native_page_delivery')>(),saveVerifiedNativePage:mockPageDelivery}));

import { PageToolsDispatcher,pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { clipboard } from 'electron';
import { isAgentNativePageArtifactSafe } from '../tools/native_page_privacy';

function pageSource(){
 const contents={isDestroyed:()=>false,getURL:()=> 'https://example.test/public',isLoadingMainFrame:()=>false,savePage:vi.fn(async()=>undefined)};
 const tab:any={id:'tab-save',profileId:'default',partition:'persist:default',windowId:'window-save',documentGeneration:1,title:'Public',url:'https://example.test/public',view:{webContents:contents}};
 const owner:any={isDestroyed:()=>false,webContents:{id:101}};
 vi.spyOn(tabsModule,'getBrowserTabs').mockReturnValue(new Map([[tab.id,tab]])as any);vi.spyOn(tabsModule,'getWindowRefForTab').mockReturnValue(owner);vi.spyOn(tabsModule,'getTabWindowIdForWebContents').mockReturnValue(tab.windowId);
 vi.spyOn(windowContextRegistry,'getContextForSender').mockReturnValue({id:tab.profileId,partition:tab.partition,status:'active'}as any);vi.spyOn(windowContextRegistry,'getWindowLifecycle').mockReturnValue({state:'active',revision:1,ownerProfileId:tab.profileId,partition:tab.partition});
 return {tab,contents};
}
function resetPageDelivery(){
 vi.restoreAllMocks();vi.clearAllMocks();pageToolsDispatcher.setAgentStatus(false,'USER');
 mockPageDelivery.mockImplementation(async(_destination,format,capture,current)=>{expect(await current()).toBe(true);await capture('/fixture/staged.html',format);if(!await current())return {status:'context_changed',committed:false,assetsPublished:false};return {status:'delivered',schemaVersion:1,format,bytes:100,sha256:'a'.repeat(64),assetFiles:0,assetBytes:0,bundleSha256:'b'.repeat(64)};});
}
describe('Copy URL, Save Page and Share (Task 6)', () => {
  beforeEach(() => {
    resetPageDelivery();
  });

  it('6.1: copies URL exclusively from committed navigation snapshot of active tab', async () => {
    const f=pageSource();const mockTab=f.tab;mockTab.snapshot={committedUrl:'https://example.com/committed-page'};mockClipboard.readText.mockReturnValue(mockTab.snapshot.committedUrl);
    const result = await pageToolsDispatcher.executeCommand('copy-url', mockTab.view.webContents);
    expect(result.status).toBe('success');
    expect(result.data?.url).toBe('https://example.com/committed-page');
    expect(clipboard.writeText).toHaveBeenCalledWith('https://example.com/committed-page');
  });

  it('6.2: captures through the verified page service rather than writing directly to the selected path',async()=>{
    const f=pageSource();mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/path/to/page.html'});
    const result=await pageToolsDispatcher.executeCommand('save-page',f.contents as any);
    expect(result.status).toBe('success');expect(result.data?.filePath).toBe('/path/to/page.html');expect(result.data?.delivery).toMatchObject({status:'delivered',format:'HTMLComplete'});
    expect(mockPageDelivery).toHaveBeenCalledWith('/path/to/page.html','HTMLComplete',expect.any(Function),expect.any(Function),expect.any(Function));expect(f.contents.savePage).toHaveBeenCalledWith('/fixture/staged.html','HTMLComplete');
  });

  it('6.3: returns clean error/status for share when unsupported rather than crashing', async () => {
    const mockTab: any = {
      id: 'tab-share',
      profileId: 'default',
      url: 'https://example.com',
      snapshot: { committedUrl: 'https://example.com' },
      view: { webContents: { isDestroyed: () => false } },
    };

    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);

    const result = await pageToolsDispatcher.executeCommand('share-page', mockTab.view.webContents);
    expect(result.status === 'success' || result.status === 'error').toBe(true);
    if (result.status === 'success') {
      expect(result.data?.url).toBe('https://example.com');
    }
  });
});


describe('page format, source and uncertain delivery',()=>{
 beforeEach(resetPageDelivery);
 it.each([
  ['MHTML','/selected/page.html','MHTML'],['HTMLOnly','/selected/page.mhtml','HTMLOnly'],['HTMLComplete','/selected/page.mhtml','HTMLComplete'],
  [undefined,'/selected/page.MHTML','MHTML'],[undefined,'/selected/page.MHT','MHTML'],[undefined,'/selected/page.html','HTMLComplete'],
 ])('honors explicit format %s and selected path %s',async(requested,destination,expected)=>{
  const f=pageSource();mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:destination});
  const result=await pageToolsDispatcher.executeCommand('save-page',f.contents as any,requested?{format:requested}:undefined);
  expect(result.status).toBe('success');expect(result.data?.format).toBe(expected);expect(f.contents.savePage).toHaveBeenCalledWith('/fixture/staged.html',expected);
  if(requested==='MHTML')expect(mockDialog.showSaveDialog.mock.calls[0][1].defaultPath).toBe('Public.mhtml');
 });
 it('rejects unsupported formats before asking for a destination',async()=>{
  const f=pageSource();expect((await pageToolsDispatcher.executeCommand('save-page',f.contents as any,{format:'PDF'})).status).toBe('error');expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();expect(mockPageDelivery).not.toHaveBeenCalled();
 });
 it('preserves native picker cancellation without a capture',async()=>{
  const f=pageSource();mockDialog.showSaveDialog.mockResolvedValue({canceled:true});expect((await pageToolsDispatcher.executeCommand('save-page',f.contents as any)).status).toBe('cancelled');expect(mockPageDelivery).not.toHaveBeenCalled();expect(f.contents.savePage).not.toHaveBeenCalled();
 });
 it('refuses same-URL navigation while the destination picker is open',async()=>{
  const f=pageSource();mockDialog.showSaveDialog.mockImplementation(async()=>{f.tab.documentGeneration++;return {canceled:false,filePath:'/selected/page.html'};});
  expect((await pageToolsDispatcher.executeCommand('save-page',f.contents as any)).status).toBe('error');expect(mockPageDelivery).not.toHaveBeenCalled();expect(f.contents.savePage).not.toHaveBeenCalled();
 });
 it.each(['context','failure'])('reports published resources without a selected document on %s',async kind=>{
  const {NativePageDeliveryError}=await import('../tools/native_page_delivery.js');const f=pageSource();mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/selected/page.html'});
  if(kind==='context')mockPageDelivery.mockResolvedValue({status:'context_changed',committed:false,assetsPublished:true});else mockPageDelivery.mockRejectedValue(new NativePageDeliveryError(false,true));
  const result=await pageToolsDispatcher.executeCommand('save-page',f.contents as any);expect(result.status).toBe('error');expect(result.data).toEqual({deliveryUncertain:true,documentCommitted:false,resourcesPublished:true});expect(JSON.stringify(result)).not.toContain('/selected/');
 });
 it.each([false,true])('rejects agent takeover during the manual picker even if control returns (returned=%s)',async returned=>{
  const f=pageSource();mockDialog.showSaveDialog.mockImplementation(async()=>{pageToolsDispatcher.setAgentStatus(true,'AI');if(returned)pageToolsDispatcher.setAgentStatus(false,'USER');return {canceled:false,filePath:'/selected/page.html'};});
  expect((await pageToolsDispatcher.executeCommand('save-page',f.contents as any)).status).toBe('error');expect(mockPageDelivery).not.toHaveBeenCalled();expect(f.contents.savePage).not.toHaveBeenCalled();
 });
 it('does not expose raw picker/filesystem errors',async()=>{
  const f=pageSource();mockDialog.showSaveDialog.mockRejectedValue(new Error('/private/selected/page.html'));
  const result=await pageToolsDispatcher.executeCommand('save-page',f.contents as any);expect(result.status).toBe('error');expect(JSON.stringify(result)).not.toContain('/private/');expect(mockPageDelivery).not.toHaveBeenCalled();
 });
 it('withholds success if the source retires after the publishing service returns',async()=>{
  const f=pageSource();mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/selected/page.html'});
  mockPageDelivery.mockImplementation(async()=>{f.tab.documentGeneration++;return {status:'delivered',schemaVersion:1,format:'HTMLComplete',bytes:100,sha256:'a'.repeat(64),assetFiles:1,assetBytes:3,bundleSha256:'b'.repeat(64)};});
  const result=await pageToolsDispatcher.executeCommand('save-page',f.contents as any);expect(result.status).toBe('error');expect(result.data).toEqual({deliveryUncertain:true,documentCommitted:true,resourcesPublished:true});expect(JSON.stringify(result)).not.toContain('/selected/');
 });
});


describe('authorized page task service with owned capture',()=>{
 beforeEach(resetPageDelivery);
 async function taskSource(format:'html_only'|'html_complete'|'mhtml'='html_complete'){
  const f=pageSource(),dispatcher=new PageToolsDispatcher(),controller=new AbortController();dispatcher.setAgentStatus(true,'AI');
  const {browserToolCommandDigest}=await import('../tools/browser_task_contracts.js');
  const scope={task_id:'page-task',profile_id:f.tab.profileId,tab_id:f.tab.id,window_id:f.tab.windowId,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)},command={tool:'save_page' as const,format},digest=browserToolCommandDigest(command);
  const context={scope,available_tools:['save_page' as const],scoped_tabs:[f.tab.id]},action={actionId:'page-action',actionType:'native_tool',value:JSON.stringify(command)};
  const authority={beginNativeToolAction:vi.fn(async()=>({schema_version:1 as const,scope:{...scope},action_id:action.actionId,command_sha256:digest,dispatch_authorized:true as const}))};
  const isAllowed=vi.fn(async()=>true),isCurrent=vi.fn(async()=>true),document={documentId:'public-page',documentGraph:'c'.repeat(64),mutationEpoch:0};
  mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/selected/page.html'});
  return {...f,dispatcher,controller,scope,authority,isAllowed,isCurrent,request:{context,action,authority,document,signal:controller.signal,isCurrent,pageExport:{isAllowed}}};
 }
 it.each(['html_only','html_complete','mhtml']as const)('executes authorized %s while retaining manual control guard and suppressing paths',async format=>{
  const f=await taskSource(format);try{
   expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope).capabilities.find(c=>c.tool==='save_page')?.available).toBe(false);
   expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope,false,false,false,false,false,false,true).capabilities.find(c=>c.tool==='save_page')?.available).toBe(true);
   expect((await f.dispatcher.executeCommand('save-page',f.contents as any)).status).toBe('error');expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();
   const result=await f.dispatcher.executeTaskTool(f.request);expect(result.executionStatus).toBe('dispatched');expect(result.tool).toBe('save_page');expect(JSON.stringify(result)).not.toContain('/selected/');expect(f.authority.beginNativeToolAction).toHaveBeenCalledOnce();expect(f.dispatcher.isAgentControlActive()).toBe(true);
   expect(mockPageDelivery.mock.calls.at(-1)?.[5]).toBe(isAgentNativePageArtifactSafe);
   expect(f.contents.savePage).toHaveBeenCalledWith('/fixture/staged.html',{html_only:'HTMLOnly',html_complete:'HTMLComplete',mhtml:'MHTML'}[format]);
  }finally{f.controller.abort();await f.dispatcher.waitForNativeExportIdle(f.contents as any);}
 });
 it.each(['policy','document','signal','wrong-policy','denied','context','authority'])('refuses %s before picker/native capture',async kind=>{
  const f=await taskSource();const request:any={...f.request};try{
   if(kind==='policy')delete request.pageExport;if(kind==='document')delete request.document;if(kind==='signal')delete request.signal;if(kind==='wrong-policy'){request.pdfExport=request.pageExport;delete request.pageExport;}
   if(kind==='denied')f.isAllowed.mockResolvedValue(false);if(kind==='context')f.isCurrent.mockResolvedValue(false);if(kind==='authority')f.authority.beginNativeToolAction.mockRejectedValue(new Error('Denied'));
   expect((await f.dispatcher.executeTaskTool(request)).executionStatus).toBe('denied');expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();expect(mockPageDelivery).not.toHaveBeenCalled();expect(f.contents.savePage).not.toHaveBeenCalled();
  }finally{f.controller.abort();await f.dispatcher.waitForNativeExportIdle(f.contents as any);}
 });
 it.each(['generation','cancel','profile','window','view'])('supplies the owning guard to page capture and publication: %s',async kind=>{
  const f=await taskSource();let invoked=false;
  try{
   mockPageDelivery.mockImplementation(async(_path,_format,_capture,current,guard)=>{
    expect(await current()).toBe(true);expect(guard).toBeTypeOf('function');
    if(kind==='generation')f.tab.documentGeneration++;
    if(kind==='cancel')f.controller.abort();
    if(kind==='profile')vi.mocked(windowContextRegistry.getContextForSender).mockReturnValue({id:f.tab.profileId,partition:f.tab.partition,status:'deleting'}as any);
    if(kind==='window')vi.mocked(windowContextRegistry.getWindowLifecycle).mockReturnValue({state:'closing',revision:1,ownerProfileId:f.tab.profileId,partition:f.tab.partition}as any);
    if(kind==='view')f.tab.view={webContents:{isDestroyed:()=>false}};
    expect(()=>guard()).toThrow();invoked=true;return {status:'context_changed',committed:false,assetsPublished:false};
   });
   const result=await f.dispatcher.executeTaskTool(f.request);expect(invoked).toBe(true);expect(result.executionStatus).not.toBe('dispatched');expect(f.contents.savePage).not.toHaveBeenCalled();expect(JSON.stringify(result)).not.toContain('/selected/');
  }finally{f.controller.abort();await f.dispatcher.waitForNativeExportIdle(f.contents as any);}
 });
 it('does not register a different actual format as the requested file delivery',async()=>{
  const f=await taskSource('mhtml');try{mockPageDelivery.mockResolvedValue({status:'delivered',schemaVersion:1,format:'HTMLOnly',bytes:100,sha256:'a'.repeat(64),assetFiles:0,assetBytes:0,bundleSha256:'b'.repeat(64)});
   expect((await f.dispatcher.executeTaskTool(f.request)).executionStatus).toBe('unknown');
  }finally{f.controller.abort();await f.dispatcher.waitForNativeExportIdle(f.contents as any);}
 });
 it.each(['picker','capture'])('rechecks the host data guard during %s',async phase=>{
  const f=await taskSource();try{
   if(phase==='picker')mockDialog.showSaveDialog.mockImplementation(async()=>{f.isAllowed.mockResolvedValue(false);return {canceled:false,filePath:'/selected/page.html'};});
   else f.contents.savePage.mockImplementation(async()=>{f.isAllowed.mockResolvedValue(false);});
   const result=await f.dispatcher.executeTaskTool(f.request);expect(['failed','unknown']).toContain(result.executionStatus);expect(JSON.stringify(result)).not.toContain('/selected/');
   if(phase==='picker')expect(mockPageDelivery).not.toHaveBeenCalled();
  }finally{f.controller.abort();await f.dispatcher.waitForNativeExportIdle(f.contents as any);}
 });
});


describe('authorized clipboard URL service',()=>{
 beforeEach(resetPageDelivery);
 async function source(){
  const f=pageSource(),dispatcher=new PageToolsDispatcher();dispatcher.setAgentStatus(true,'AI');let value='PRIVATE ORIGINAL';
  mockClipboard.writeText.mockImplementation(async(text:string)=>{value=text;});mockClipboard.readText.mockImplementation(async()=>value);
  const {browserToolCommandDigest}=await import('../tools/browser_task_contracts.js');const scope={task_id:'copy-task',profile_id:f.tab.profileId,window_id:f.tab.windowId,tab_id:f.tab.id,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
  const command={tool:'copy_url'}as const,action={actionId:'copy-action',actionType:'native_tool',value:JSON.stringify(command)},digest=browserToolCommandDigest(command);
  const controller=new AbortController(),isAllowed=vi.fn(async()=>true),isCurrent=vi.fn(async()=>true),document={documentId:'copy-document',documentGraph:'c'.repeat(64),mutationEpoch:0};
  const authority={beginNativeToolAction:vi.fn(async()=>({schema_version:1,scope,action_id:action.actionId,command_sha256:digest,dispatch_authorized:true}))};
  return {...f,dispatcher,scope,action,controller,isAllowed,isCurrent,document,digest,authority,replace:(text:string)=>{value=text;},request:{context:{scope,available_tools:['copy_url'],scoped_tabs:[scope.tab_id]},action,authority,isCurrent,document,signal:controller.signal,clipboardCopy:{isAllowed}}as any};
 }
 it.each(['cancel', 'generation', 'partition', 'view'] as const)('does not start native clipboard mutation if %s changes after the last async check', async change => {
  const f = await source(), module = await import('../tools/native_clipboard_delivery.js'), original = module.copyVerifiedNativeUrl;
  let checks = 0;
  const spy = vi.spyOn(module, 'copyVerifiedNativeUrl').mockImplementation((url, clipboard, current, policy, beforeWrite) => original(url, clipboard, async () => {
   const valid = await current(); checks++;
   if (checks === 1) queueMicrotask(() => {
    if (change === 'cancel') f.controller.abort();
    if (change === 'generation') f.tab.documentGeneration++;
    if (change === 'partition') f.tab.partition = 'persist:foreign';
    if (change === 'view') f.tab.view = { webContents: { ...f.contents } };
   });
   return valid;
  }, policy, beforeWrite));
  try {
   const result = await f.dispatcher.executeTaskTool(f.request); await f.dispatcher.waitForNativeClipboardIdle();
   expect(f.authority.beginNativeToolAction).toHaveBeenCalledOnce(); expect(checks).toBe(1);
   expect(result.executionStatus).not.toBe('succeeded'); expect(mockClipboard.writeText).not.toHaveBeenCalled(); expect(mockClipboard.readText).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); f.controller.abort(); await f.dispatcher.waitForNativeClipboardIdle(); }
 });
 it('requires explicit host opt-in, preserves manual guard and freshly observes task-owned URL only',async()=>{
  const f=await source();try{
   expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope).capabilities.find(x=>x.tool==='copy_url')?.available).toBe(false);
   expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope,false,false,false,false,false,false,false,true).capabilities.find(x=>x.tool==='copy_url')?.available).toBe(true);
   expect((await f.dispatcher.executeCommand('copy-url',f.contents as any)).status).toBe('error');expect(mockClipboard.writeText).not.toHaveBeenCalled();
   const result=await f.dispatcher.executeTaskTool(f.request);expect(result.executionStatus).toBe('dispatched');expect(JSON.stringify(result)).not.toContain('https://');expect(mockClipboard.writeText).toHaveBeenCalledExactlyOnceWith(f.contents.getURL());
   const observe=()=>f.dispatcher.observeTaskTool({before:f.scope,actionId:f.action.actionId,commandSha256:f.digest,readDocument:async()=>f.document});
   expect((await observe()).state).toEqual({kind:'clipboard_url',matches:true});f.replace('PRIVATE OTHER');expect((await observe()).state).toEqual({kind:'clipboard_url',matches:false});
   f.controller.abort();expect((await observe()).state.kind).toBe('unavailable');
  }finally{f.controller.abort();await f.dispatcher.waitForNativeClipboardIdle();}
 });
 it.each(['policy','document','signal','denied','context','authority'])('refuses %s before clipboard mutation',async kind=>{
  const f=await source();try{
   if(kind==='policy')delete f.request.clipboardCopy;if(kind==='document')delete f.request.document;if(kind==='signal')delete f.request.signal;if(kind==='denied')f.isAllowed.mockResolvedValue(false);if(kind==='context')f.isCurrent.mockResolvedValue(false);if(kind==='authority')f.authority.beginNativeToolAction.mockRejectedValue(new Error('Denied'));
   expect((await f.dispatcher.executeTaskTool(f.request)).executionStatus).toBe('denied');expect(mockClipboard.writeText).not.toHaveBeenCalled();
  }finally{f.controller.abort();await f.dispatcher.waitForNativeClipboardIdle();}
 });
 it('retains a global clipboard slot after cancellation until the actual write settles',async()=>{
  const f=await source();let release!:()=>void;
  mockClipboard.writeText.mockImplementation(async(text:string)=>{await new Promise<void>(resolve=>{release=resolve;});f.replace(text);});
  const pending=f.dispatcher.executeTaskTool(f.request);
  try{await vi.waitFor(()=>expect(release).toBeTypeOf('function'));f.controller.abort();expect((await pending).executionStatus).toBe('unknown');
   expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope,false,false,false,false,false,false,false,true).capabilities.find(x=>x.tool==='copy_url')?.available).toBe(false);
  }finally{release?.();await f.dispatcher.waitForNativeClipboardIdle();}
  expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope,false,false,false,false,false,false,false,true).capabilities.find(x=>x.tool==='copy_url')?.available).toBe(true);
 });
});
