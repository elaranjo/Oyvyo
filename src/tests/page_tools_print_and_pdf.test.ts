import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockDialog, mockFileDelivery, mockPdfArtifactSafe } = vi.hoisted(() => ({
  mockFileDelivery: vi.fn(),
  mockPdfArtifactSafe: vi.fn(),
  mockDialog: {
    showSaveDialog: vi.fn(),
  },
}));

vi.mock('electron', () => ({
  dialog: mockDialog,
  clipboard: {},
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

vi.mock('../tools/native_file_delivery', async importOriginal => ({ ...await importOriginal<typeof import('../tools/native_file_delivery')>(), writeVerifiedNativeFile: mockFileDelivery }));
vi.mock('../core/agent_pdf', async importOriginal => ({ ...await importOriginal<typeof import('../core/agent_pdf')>(), isAgentPdfExportArtifactSafe: mockPdfArtifactSafe }));

import { pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { dialog } from 'electron';

describe('Print and PDF Page Tools (Task 5)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
    vi.spyOn(windowContextRegistry, 'getWindowLifecycle').mockReturnValue({state:'active',revision:1,ownerProfileId:'default',partition:'persist:default'});
    mockFileDelivery.mockResolvedValue({status:'delivered',schemaVersion:1,bytes:24,sha256:'a'.repeat(64)});
    mockPdfArtifactSafe.mockResolvedValue(true);
  });

  it('5.1: triggers silent/standard print via active tab webContents', async () => {
    const mockPrint = vi.fn((_options: any, callback: (success: boolean, reason?: string) => void) => {
      callback(true);
    });

    const mockTab: any = {
      id: 'tab-p1',
      documentGeneration: 0, profileId: 'default', partition:'persist:default',
      windowId: 'window-101',
      url: 'https://example.com/invoice',
      view: {
        webContents: {
          isDestroyed: () => false, getURL: () => 'https://example.test/', isLoadingMainFrame: () => false,
          print: mockPrint,
        },
      },
    };

    const mockWindow: any = { id: 101, isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-101');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ status:'active', id: 'default',partition:'persist:default' } as any);

    const result = await pageToolsDispatcher.executeCommand('print', mockTab.view.webContents as any, { silent: true });
    expect(result.status).toBe('success');
    expect(mockPrint).toHaveBeenCalledWith(
      expect.objectContaining({ silent: true, printBackground: true }),
      expect.any(Function)
    );
  });

  it('5.2: saves as PDF to native picker path with atomic file creation', async () => {
    const fakeBuffer = Buffer.from('%PDF-1.4 test data');
    const mockPrintToPDF = vi.fn().mockResolvedValue(fakeBuffer);

    const mockTab: any = {
      id: 'tab-p2',
      documentGeneration: 0, profileId: 'default', partition:'persist:default',
      windowId: 'window-102',
      title: 'Invoice 123',
      url: 'https://example.com/invoice',
      view: {
        webContents: {
          isDestroyed: () => false, getURL: () => 'https://example.test/', isLoadingMainFrame: () => false,
          printToPDF: mockPrintToPDF,
        },
      },
    };

    const mockWindow: any = { isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-102');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ status:'active', id: 'default',partition:'persist:default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: false, filePath: '/tmp/test-invoice.pdf' });

    const result = await pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any, { landscape: true });
    expect(result.status).toBe('success');
    expect(result.data?.filePath).toBe('/tmp/test-invoice.pdf');
    expect(mockFileDelivery).toHaveBeenCalledWith('/tmp/test-invoice.pdf',fakeBuffer,expect.any(Function),expect.any(Function));
    expect(result.data?.delivery).toMatchObject({status:'delivered',schemaVersion:1});
    expect(mockPrintToPDF).toHaveBeenCalledWith(
      expect.objectContaining({ landscape: true, printBackground: true })
    );
  });

  it('5.3: handles cancellation in save as PDF without error', async () => {
    const mockTab: any = {
      id: 'tab-p3',
      documentGeneration: 0, profileId: 'default', partition:'persist:default',
      windowId: 'window-103',
      url: 'https://example.com/cancel',
      view: {
        webContents: {
          isDestroyed: () => false, getURL: () => 'https://example.test/', isLoadingMainFrame: () => false,
          printToPDF: vi.fn(),
        },
      },
    };

    const mockWindow: any = { isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-103');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ status:'active', id: 'default',partition:'persist:default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: true, filePath: '' });

    const result = await pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any);
    expect(result.status).toBe('cancelled');
  });

  it('does not start PDF capture when the owner tab closes while the save dialog is open', async () => {
    let finishDialog!: (result: { canceled: boolean; filePath: string }) => void;
    const showSaveDialog = new Promise<{ canceled: boolean; filePath: string }>((resolve) => { finishDialog = resolve; });
    (dialog.showSaveDialog as any).mockReturnValue(showSaveDialog);
    const tabMap = new Map<string, any>();
    const mockPrintToPDF = vi.fn().mockResolvedValue(Buffer.from('%PDF-1.4'));
    const mockTab: any = {
      id: 'tab-p4', documentGeneration: 0, profileId: 'default', partition: 'persist:default', windowId: 'window-104',
      title: 'Invoice', url: 'https://example.com/invoice',
      view: { webContents: { isDestroyed: () => false, getURL: () => 'https://example.test/', isLoadingMainFrame: () => false, printToPDF: mockPrintToPDF } },
    };
    tabMap.set(mockTab.id, mockTab);
    const mockWindow: any = { id: 104, isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-104');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(tabMap as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ status:'active', id: 'default', partition: 'persist:default' } as any);

    const pending = pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any);
    await Promise.resolve();
    tabMap.delete(mockTab.id);
    finishDialog({ canceled: false, filePath: '/tmp/should-not-create.pdf' });

    const result = await pending;
    expect(result.status).toBe('error');
    expect(mockPrintToPDF).not.toHaveBeenCalled();
  });

  it('does not write a PDF if its owner tab closes during capture', async () => {
    let finishCapture!: (value: Buffer) => void;
    const capture = new Promise<Buffer>((resolve) => { finishCapture = resolve; });
    const mockPrintToPDF = vi.fn(() => capture);
    const tabMap = new Map<string, any>();
    const mockTab: any = {
      id: 'tab-p5', documentGeneration: 0, profileId: 'default', partition: 'persist:default', windowId: 'window-105',
      title: 'Invoice', url: 'https://example.com/invoice',
      view: { webContents: { isDestroyed: () => false, getURL: () => 'https://example.test/', isLoadingMainFrame: () => false, printToPDF: mockPrintToPDF } },
    };
    tabMap.set(mockTab.id, mockTab);
    const mockWindow: any = { id: 105, isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-105');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(tabMap as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ status:'active', id: 'default', partition: 'persist:default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: false, filePath: '/tmp/closed-owner.pdf' });

    const pending = pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any);
    await vi.waitFor(() => expect(mockPrintToPDF).toHaveBeenCalledOnce());
    tabMap.delete(mockTab.id);
    finishCapture(Buffer.from('%PDF-1.4'));

    const result = await pending;
    expect(result.status).toBe('error');
    expect(mockFileDelivery).not.toHaveBeenCalled();
  });
});

describe('PDF delivery result boundaries',()=>{
 beforeEach(()=>{vi.restoreAllMocks();vi.clearAllMocks();pageToolsDispatcher.setAgentStatus(false,'USER');vi.spyOn(windowContextRegistry,'getWindowLifecycle').mockReturnValue({state:'active',revision:1,ownerProfileId:'default',partition:'persist:default'});});
 function source(data=Buffer.from('%PDF-1.7 public')){
  const contents={isDestroyed:()=>false,getURL:()=> 'https://example.test/',isLoadingMainFrame:()=>false,printToPDF:vi.fn(async()=>data)};
  const tab:any={id:'pdf-boundary',documentGeneration:0,profileId:'default',partition:'persist:default',windowId:'window-109',title:'Public',url:'https://example.test/',view:{webContents:contents}};
  const owner:any={isDestroyed:()=>false};
  vi.spyOn(tabsModule,'getWindowRefForTab').mockReturnValue(owner);vi.spyOn(tabsModule,'getTabWindowIdForWebContents').mockReturnValue('window-109');
  vi.spyOn(tabsModule,'getBrowserTabs').mockReturnValue(new Map([[tab.id,tab]])as any);vi.spyOn(windowContextRegistry,'getContextForSender').mockReturnValue({status:'active',id:'default',partition:'persist:default'}as any);
  mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/tmp/fixture-selected.pdf'});return contents;
 }
 it.each([false,true])('does not announce success when file context retires (committed=%s)',async committed=>{
  const contents=source();mockFileDelivery.mockResolvedValue({status:'context_changed',committed});
  const result=await pageToolsDispatcher.executeCommand('print-to-pdf',contents as any);expect(result.status).toBe('error');expect(result.data).toEqual({deliveryUncertain:committed});
 });
 it('preserves post-commit uncertainty and omits raw filesystem errors',async()=>{
  const {NativeFileDeliveryError}=await import('../tools/native_file_delivery.js');const contents=source();mockFileDelivery.mockRejectedValue(new NativeFileDeliveryError(true));
  const result=await pageToolsDispatcher.executeCommand('print-to-pdf',contents as any);expect(result.status).toBe('error');expect(result.data).toEqual({deliveryUncertain:true});expect(result.error).toBe('Não foi possível confirmar a entrega do PDF.');
 });
 it.each([Buffer.alloc(0),Buffer.from('not a PDF')])('refuses non-PDF output before starting a file write %#',async data=>{
  const contents=source(data);const result=await pageToolsDispatcher.executeCommand('print-to-pdf',contents as any);expect(result.status).toBe('error');expect(mockFileDelivery).not.toHaveBeenCalled();
 });
});


describe('PDF document and lifecycle scope', () => {
 beforeEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); pageToolsDispatcher.setAgentStatus(false, 'USER'); });
 function fixture() {
  const contents = {isDestroyed:()=>false, getURL:vi.fn(()=> 'https://example.test/public'), isLoadingMainFrame:vi.fn(()=>false), printToPDF:vi.fn(async()=>Buffer.from('%PDF-1.7 public'))};
  const profile:any={id:'default',partition:'persist:default',status:'active'};
  const lifecycle:any={state:'active',revision:1,ownerProfileId:profile.id,partition:profile.partition};
  const tab:any={id:'pdf-scope',documentGeneration:3,profileId:profile.id,partition:profile.partition,windowId:'window-110',title:'Public',view:{webContents:contents}};
  const owner:any={webContents:{id:110},isDestroyed:()=>false};
  vi.spyOn(tabsModule,'getBrowserTabs').mockReturnValue(new Map([[tab.id,tab]])as any);
  vi.spyOn(tabsModule,'getWindowRefForTab').mockReturnValue(owner);
  vi.spyOn(tabsModule,'getTabWindowIdForWebContents').mockReturnValue(tab.windowId);
  vi.spyOn(windowContextRegistry,'getContextForSender').mockReturnValue(profile);
  vi.spyOn(windowContextRegistry,'getWindowLifecycle').mockImplementation(()=>({...lifecycle}));
  mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/tmp/scope-fixture.pdf'});
  mockFileDelivery.mockResolvedValue({status:'delivered',schemaVersion:1,bytes:15,sha256:'a'.repeat(64)});
  const mutate=(kind:string)=>{
   if(kind==='same-url-navigation')tab.documentGeneration++;
   if(kind==='url')contents.getURL.mockReturnValue('https://example.test/other');
   if(kind==='loading')contents.isLoadingMainFrame.mockReturnValue(true);
   if(kind==='profile-retired')profile.status='deleting';
   if(kind==='lifecycle-revision')lifecycle.revision++;
   if(kind==='window-closing')lifecycle.state='closing';
  };
  return {contents,tab,mutate};
 }
 const kinds=['same-url-navigation','url','loading','profile-retired','lifecycle-revision','window-closing'];
 it.each(kinds)('does not capture if %s changes during the picker',async kind=>{
  const f=fixture();mockDialog.showSaveDialog.mockImplementation(async()=>{f.mutate(kind);return {canceled:false,filePath:'/tmp/scope-fixture.pdf'};});
  const result=await pageToolsDispatcher.executeCommand('print-to-pdf',f.contents as any);
  expect(result.status).toBe('error');expect(f.contents.printToPDF).not.toHaveBeenCalled();expect(mockFileDelivery).not.toHaveBeenCalled();expect(result.data).toBeUndefined();
 });
 it.each(kinds)('does not write if %s changes during capture',async kind=>{
  const f=fixture();f.contents.printToPDF.mockImplementation(async()=>{f.mutate(kind);return Buffer.from('%PDF-1.7 public');});
  const result=await pageToolsDispatcher.executeCommand('print-to-pdf',f.contents as any);
  expect(result.status).toBe('error');expect(mockFileDelivery).not.toHaveBeenCalled();expect(result.data).toBeUndefined();
 });
 it.each(kinds)('passes %s invalidation to the writer and rejects a late delivery',async kind=>{
  const f=fixture();mockFileDelivery.mockImplementation(async(_path,_data,current)=>{
   expect(await current()).toBe(true);f.mutate(kind);expect(await current()).toBe(false);
   return {status:'delivered',schemaVersion:1,bytes:15,sha256:'a'.repeat(64)};
  });
  const result=await pageToolsDispatcher.executeCommand('print-to-pdf',f.contents as any);
  expect(result.status).toBe('error');expect(result.data).toEqual({deliveryUncertain:true});
 });
 it.each(['generation-missing','loading'])('does not even open a picker for initial %s',async kind=>{
  const f=fixture();if(kind==='generation-missing')delete f.tab.documentGeneration;else f.mutate('loading');
  const result=await pageToolsDispatcher.executeCommand('print-to-pdf',f.contents as any);
  expect(result.status).toBe('error');expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();expect(mockFileDelivery).not.toHaveBeenCalled();
 });
});


describe('authorized task PDF service',()=>{
 beforeEach(()=>{vi.restoreAllMocks();vi.clearAllMocks();mockPdfArtifactSafe.mockResolvedValue(true);});
 async function fixture(){
  const {PageToolsDispatcher}=await import('../tools/page_tools_dispatcher.js');
  const {browserToolCommandDigest}=await import('../tools/browser_task_contracts.js');
  const contents:any={isDestroyed:()=>false,getURL:()=> 'https://example.test/public',isLoadingMainFrame:()=>false,printToPDF:vi.fn(async()=>Buffer.from('%PDF-1.7 public'))};
  const tab:any={id:'pdf-task-tab',profileId:'default',partition:'persist:default',documentGeneration:1,windowId:'window-pdf',title:'Public',view:{webContents:contents}};
  const owner:any={isDestroyed:()=>false,webContents:{id:110}};
  vi.spyOn(tabsModule,'getBrowserTabs').mockReturnValue(new Map([[tab.id,tab]]) as any);vi.spyOn(tabsModule,'getWindowRefForTab').mockReturnValue(owner);
  vi.spyOn(tabsModule,'getTabWindowIdForWebContents').mockReturnValue(tab.windowId);
  vi.spyOn(windowContextRegistry,'getContextForSender').mockReturnValue({id:tab.profileId,partition:tab.partition,status:'active'}as any);
  vi.spyOn(windowContextRegistry,'getWindowLifecycle').mockReturnValue({state:'active',revision:1,ownerProfileId:tab.profileId,partition:tab.partition});
  const scope={task_id:'pdf-task',profile_id:tab.profileId,tab_id:tab.id,window_id:tab.windowId,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
  const command={tool:'save_pdf' as const,landscape:false,print_background:true},digest=browserToolCommandDigest(command);
  const context={scope,available_tools:['save_pdf' as const],scoped_tabs:[tab.id]},action={actionId:'pdf-action',actionType:'native_tool',value:JSON.stringify(command)};
  const authority={beginNativeToolAction:vi.fn(async()=>({schema_version:1 as const,scope:{...scope},action_id:action.actionId,command_sha256:digest,dispatch_authorized:true as const}))};
  const dispatcher=new PageToolsDispatcher();dispatcher.setAgentStatus(true,'AI');
  const document={documentId:'public-doc',documentGraph:'c'.repeat(64),mutationEpoch:0};
  const isAllowed=vi.fn(async()=>true),isCurrent=vi.fn(async()=>true);
  mockDialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:'/tmp/task-selected.pdf'});
  mockFileDelivery.mockResolvedValue({status:'delivered',schemaVersion:1,bytes:14,sha256:'d'.repeat(64)});
  const controller=new AbortController();
  return {dispatcher,tab,contents,scope,authority,isAllowed,isCurrent,document,controller,request:{context,action,authority,isCurrent,signal:controller.signal,document,pdfExport:{isAllowed}}};
 }
 it('discovers PDF only with the host opt-in and executes without releasing the manual busy guard',async()=>{
  const f=await fixture();expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope).capabilities.find(x=>x.tool==='save_pdf')?.available).toBe(false);
  expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope,false,false,false,false,false,true).capabilities.find(x=>x.tool==='save_pdf')?.available).toBe(true);
  expect((await f.dispatcher.executeCommand('print-to-pdf',f.contents)).status).toBe('error');expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();
  const result=await f.dispatcher.executeTaskTool(f.request);expect(result.executionStatus).toBe('dispatched');expect(result.tool).toBe('save_pdf');
  expect(f.authority.beginNativeToolAction).toHaveBeenCalledOnce();expect(mockDialog.showSaveDialog).toHaveBeenCalledOnce();expect(mockFileDelivery).toHaveBeenCalledOnce();
  expect(JSON.stringify(result)).not.toContain('/tmp/task-selected.pdf');expect(f.dispatcher.isAgentControlActive()).toBe(true);
 });
 it('does not write a generated task PDF when artifact privacy inspection fails',async()=>{
  const f=await fixture();mockPdfArtifactSafe.mockResolvedValue(false);
  const result=await f.dispatcher.executeTaskTool(f.request);
  expect(mockPdfArtifactSafe).toHaveBeenCalledOnce();expect(mockPdfArtifactSafe).toHaveBeenCalledWith(Buffer.from('%PDF-1.7 public'));
  expect(result.executionStatus).toBe('failed');expect(mockFileDelivery).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toContain('/tmp/task-selected.pdf');
 });
 it.each(['missing-signal','missing-policy','missing-document','policy-denied','policy-error','context','authority'])('does not open a picker or write on %s',async kind=>{
  const f=await fixture();const request:any={...f.request};
  if(kind==='missing-signal')delete request.signal;if(kind==='missing-policy')delete request.pdfExport;if(kind==='missing-document')delete request.document;
  if(kind==='policy-denied')f.isAllowed.mockResolvedValue(false);if(kind==='policy-error')f.isAllowed.mockRejectedValue(new Error('Private'));
  if(kind==='context')f.isCurrent.mockResolvedValue(false);if(kind==='authority')f.authority.beginNativeToolAction.mockRejectedValue(new Error('Denied'));
  const result=await f.dispatcher.executeTaskTool(request);expect(result.executionStatus).toBe('denied');expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();expect(mockFileDelivery).not.toHaveBeenCalled();
 });
 it.each(['picker','capture','write'])('rechecks the privacy/task guard during %s without claiming success',async phase=>{
  const f=await fixture();
  if(phase==='picker')mockDialog.showSaveDialog.mockImplementation(async()=>{f.isAllowed.mockResolvedValue(false);return {canceled:false,filePath:'/tmp/task-selected.pdf'};});
  if(phase==='capture')f.contents.printToPDF.mockImplementation(async()=>{f.isAllowed.mockResolvedValue(false);return Buffer.from('%PDF-1.7 public');});
  if(phase==='write')mockFileDelivery.mockImplementation(async(_path,_data,current)=>{f.isAllowed.mockResolvedValue(false);expect(await current()).toBe(false);return {status:'context_changed',committed:true};});
  const result=await f.dispatcher.executeTaskTool(f.request);expect(result.executionStatus).toBe(phase==='write'?'unknown':'failed');expect(JSON.stringify(result)).not.toContain('/tmp/');
  if(phase!=='write')expect(mockFileDelivery).not.toHaveBeenCalled();
 });
 it.each(['generation','cancel','profile','window','view'])('supplies the final owning guard to the PDF commit boundary: %s',async kind=>{
  const f=await fixture();let invoked=false;
  mockFileDelivery.mockImplementation(async(_path,_data,current,guard)=>{
   expect(await current()).toBe(true);expect(guard).toBeTypeOf('function');
   if(kind==='generation')f.tab.documentGeneration++;
   if(kind==='cancel')f.controller.abort();
   if(kind==='profile')vi.mocked(windowContextRegistry.getContextForSender).mockReturnValue({id:'default',partition:'persist:default',status:'deleting'}as any);
   if(kind==='window')vi.mocked(windowContextRegistry.getWindowLifecycle).mockReturnValue({state:'closing',revision:1,ownerProfileId:'default',partition:'persist:default'}as any);
   if(kind==='view')f.tab.view={webContents:{isDestroyed:()=>false}};
   expect(()=>guard()).toThrow();invoked=true;return {status:'context_changed',committed:false};
  });
  const result=await f.dispatcher.executeTaskTool(f.request);expect(invoked).toBe(true);expect(result.executionStatus).not.toBe('dispatched');expect(JSON.stringify(result)).not.toContain('/tmp/');
 });
 it.each([false,true])('invalidates a manual PDF picker on agent takeover even after return (returned=%s)',async returned=>{
  const f=await fixture();f.dispatcher.setAgentStatus(false,'USER');mockDialog.showSaveDialog.mockImplementation(async()=>{f.dispatcher.setAgentStatus(true,'AI');if(returned)f.dispatcher.setAgentStatus(false,'USER');return {canceled:false,filePath:'/tmp/task-selected.pdf'};});
  expect((await f.dispatcher.executeCommand('print-to-pdf',f.contents)).status).toBe('error');expect(f.contents.printToPDF).not.toHaveBeenCalled();expect(mockFileDelivery).not.toHaveBeenCalled();
 });
 it.each(['cancel','deadline'])('bounds a stalled source policy before Rust dispatch (%s)',async mode=>{
  const f=await fixture(),controller=new AbortController();f.request.signal=controller.signal;f.isAllowed.mockImplementation(()=>new Promise(()=>undefined));
  vi.useFakeTimers();try{
   const pending=f.dispatcher.executeTaskTool(f.request);await vi.advanceTimersByTimeAsync(1);
   expect(f.isAllowed).toHaveBeenCalledOnce();if(mode==='cancel')controller.abort();else await vi.advanceTimersByTimeAsync(3001);
   expect((await pending).executionStatus).toBe(mode==='cancel'?'cancelled':'denied');expect(f.authority.beginNativeToolAction).not.toHaveBeenCalled();expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
  }finally{controller.abort();vi.useRealTimers();}
 });
 it('distinguishes picker cancellation and generic picker failure',async()=>{
  const f=await fixture();mockDialog.showSaveDialog.mockResolvedValue({canceled:true});expect((await f.dispatcher.executeTaskTool(f.request)).executionStatus).toBe('cancelled');
  const g=await fixture();mockDialog.showSaveDialog.mockRejectedValue(new Error('/private/selected.pdf'));const result=await g.dispatcher.executeTaskTool(g.request);expect(result.executionStatus).toBe('failed');expect(JSON.stringify(result)).not.toContain('/private/');expect(mockFileDelivery).not.toHaveBeenCalled();
 });
});
