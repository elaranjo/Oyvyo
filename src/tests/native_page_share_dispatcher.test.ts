import {beforeEach,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>({menus:[]as Array<{item:unknown;options?:{callback:()=>void};popup:ReturnType<typeof vi.fn>;closePopup:ReturnType<typeof vi.fn>}>}));
vi.mock('electron',()=>({ShareMenu:class{record;constructor(item:unknown){this.record={item,popup:vi.fn((options:{callback:()=>void})=>{this.record.options=options;}),closePopup:vi.fn(),options:undefined as {callback:()=>void}|undefined};mock.menus.push(this.record);}popup(options:{callback:()=>void}){this.record.popup(options);}closePopup(window:unknown){this.record.closePopup(window);}},clipboard:{writeText:vi.fn(),readText:vi.fn()},dialog:{showSaveDialog:vi.fn()},app:{getPath:()=>'/tmp/unused-share-data',isReady:()=>true},safeStorage:{isAsyncEncryptionAvailable:async()=>false}}));
import {NativeExportCapture} from '../tools/native_export_capture';
import {PageToolsDispatcher} from '../tools/page_tools_dispatcher';
import * as tabs from '../main/tabs';
import {windowContextRegistry as registry} from '../profiles/window_context_registry';
beforeEach(()=>{vi.restoreAllMocks();mock.menus.length=0;});
function source(){
 const contents={isDestroyed:()=>false,getURL:()=> 'https://public.test/current',isLoadingMainFrame:()=>false};
 const owner={isDestroyed:()=>false,webContents:{}},tab:any={id:'share-tab',windowId:'share-window',profileId:'share-profile',partition:'persist:profile-share-profile',documentGeneration:1,url:'https://stale.test/',title:'PRIVATE TITLE',view:{webContents:contents}},dispatcher=new PageToolsDispatcher();
 vi.spyOn(tabs,'getBrowserTabs').mockReturnValue(new Map([[tab.id,tab]])as any);vi.spyOn(tabs,'getWindowRefForTab').mockReturnValue(owner as any);vi.spyOn(tabs,'getTabWindowIdForWebContents').mockReturnValue(tab.windowId);
 vi.spyOn(registry,'getContextForSender').mockReturnValue({id:tab.profileId,partition:tab.partition,status:'active'}as any);vi.spyOn(registry,'getWindowLifecycle').mockReturnValue({state:'active',revision:1,ownerProfileId:tab.profileId,partition:tab.partition});
 return {contents,owner,tab,dispatcher,scope:{task_id:'share-task',profile_id:tab.profileId,window_id:tab.windowId,tab_id:tab.id,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)}};
}
it('discovers a menu service but keeps task sharing unavailable without delivery confirmation',async()=>{
 const f=source();expect(f.dispatcher.getTaskToolContractCapabilities(f.scope).capabilities.find(c=>c.tool==='share_page')?.available).toBe(true);expect(f.dispatcher.getTaskToolExecutionCapabilities(f.scope).capabilities.find(c=>c.tool==='share_page')?.available).toBe(false);
 const authority={beginNativeToolAction:vi.fn()};expect((await f.dispatcher.executeTaskTool({context:{scope:f.scope,available_tools:['share_page'],scoped_tabs:[f.tab.id]},action:{actionId:'share-action',actionType:'native_tool',value:JSON.stringify({tool:'share_page'})}as any,authority,isCurrent:()=>true})).executionStatus).toBe('denied');expect(authority.beginNativeToolAction).not.toHaveBeenCalled();expect(mock.menus).toHaveLength(0);
});
it('uses only the current physical URL and owner, reporting closure without delivery',async()=>{
 const f=source(),pending=f.dispatcher.executeCommand('share-page',f.contents as any);
 await vi.waitFor(()=>expect(mock.menus).toHaveLength(1));const menu=mock.menus[0];await vi.waitFor(()=>expect(menu.options).toBeDefined());expect(menu.item).toEqual({urls:[f.contents.getURL()]});expect(menu.popup.mock.calls[0][0].window).toBe(f.owner);menu.options!.callback();
 expect(await pending).toMatchObject({status:'error',data:{state:'closed_unconfirmed',menuOpened:true,menuClosed:true,deliveryConfirmed:false}});await f.dispatcher.waitForNativeShareIdle();expect(menu.closePopup).not.toHaveBeenCalled();
});
it.each([{url:'https://foreign.test/'},{text:'PRIVATE'}, {title:'PRIVATE'}, {filePaths:['/private/file']},null,42,[]])('rejects custom share payload %s without constructing a menu',async payload=>{
 const f=source();const result=await f.dispatcher.executeCommand('share-page',f.contents as any,payload);expect(result).toMatchObject({status:'error',data:{state:'unavailable',deliveryConfirmed:false}});expect(JSON.stringify(result)).not.toContain('PRIVATE');expect(mock.menus).toHaveLength(0);
});
it('does not open a manual share menu during agent control',async()=>{
 const f=source();f.dispatcher.setAgentStatus(true,'AI');expect((await f.dispatcher.executeCommand('share-page',f.contents as any)).status).toBe('error');expect(mock.menus).toHaveLength(0);
});
it('closes on same-URL reload and holds the global menu slot until the callback',async()=>{
 const f=source(),pending=f.dispatcher.executeCommand('share-page',f.contents as any);await vi.waitFor(()=>expect(mock.menus).toHaveLength(1));const menu=mock.menus[0];await vi.waitFor(()=>expect(menu.options).toBeDefined());
 try{f.tab.documentGeneration++;await vi.waitFor(()=>expect(menu.closePopup).toHaveBeenCalledOnce());expect(await pending).toMatchObject({status:'error',data:{deliveryUncertain:true,nativeExportPending:true}});expect((await f.dispatcher.executeCommand('share-page',f.contents as any)).status).toBe('error');expect(mock.menus).toHaveLength(1);}
 finally{menu.options!.callback();await f.dispatcher.waitForNativeShareIdle();}
});
it.each([1,2])('rechecks physical document synchronously at native share boundary %s',async boundary=>{
 const f=source();let reads=0;const run=NativeExportCapture.prototype.run;
 vi.spyOn(NativeExportCapture.prototype,'run').mockImplementation(function(this:InstanceType<typeof NativeExportCapture>,target,owner,operation,current,signal,timeout){
  return run.call(this,target,owner,lease=>operation({...lease,current:async()=>{const valid=await lease.current();if(++reads===boundary)queueMicrotask(()=>{f.tab.documentGeneration++;});return valid;}}),current,signal,timeout)as ReturnType<typeof run>;
 });
 const pending=f.dispatcher.executeCommand('share-page',f.contents as any);const result=await pending;
 expect(result).toMatchObject({status:'error',data:{state:'context_changed',menuOpened:false,menuClosed:false,deliveryConfirmed:false}});expect(mock.menus).toHaveLength(boundary===1?0:1);if(mock.menus.length)expect(mock.menus[0].popup).not.toHaveBeenCalled();await f.dispatcher.waitForNativeShareIdle();
});
