/* Actual Electron/tab/window lifecycle/dispatcher/capture lease. The clipboard
 * is an in-memory fixture: this probe never reads or mutates the OS clipboard.
 * Before-mode injects only the preserved old clipboard component, not old product. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
const {app,BrowserWindow,session,clipboard}=require('electron');
const [outArg,mode,candidateArg,oldArg]=process.argv.slice(2);assert.ok(outArg&&candidateArg&&['before','current'].includes(mode));const out=path.resolve(outArg);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'results.json')));
app.on('window-all-closed',()=>{});
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-clipboard-boundary-'));app.setPath('userData',root);const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frozen={...JSON.parse(fs.readFileSync(candidateArg)).compiledSha256,[__filename]:sha(__filename),[path.resolve(candidateArg)]:sha(candidateArg),...(mode==='before'?{[path.resolve(oldArg)]:sha(oldArg)}:{})};for(const[p,h]of Object.entries(frozen))assert.equal(sha(p),h,p);
const report={schemaVersion:1,passed:false,mode,temporaryRoot:root,frozenSha256:frozen,actualElectronLifecycle:true,actualSharedDispatcher:true,actualCaptureLease:true,clipboardFixture:true,actualOsClipboard:false,authorityReceiptFixture:true,documentWitnessFixture:true,componentInjectionOnly:mode==='before',realModel:false,actualChat:false,acceptance:'not-attested',phase:'starting',cases:[]};const save=()=>fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');save();console.log(JSON.stringify({phase:'starting',temporaryRoot:root}));
process.on('uncaughtException',error=>{report.error=String(error.stack||error);report.passed=false;save();console.error(report.error);app.exit(87);});process.on('unhandledRejection',error=>{report.error=String(error?.stack||error);report.passed=false;save();console.error(report.error);app.exit(88);});
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry'),{PageToolsDispatcher}=require('../../dist/tools/page_tools_dispatcher'),tools=require('../../dist/tools/browser_task_contracts'),clipModule=require('../../dist/tools/native_clipboard_delivery');
const originalCopy=clipModule.copyVerifiedNativeUrl,originalReadback=clipModule.readVerifiedNativeClipboard,originalWrite=clipboard.writeText,originalRead=clipboard.readText;
let server,sourceUrl,owner,contents,dispatcher,windowId,expectedWrites=mode==='before'?1:0,clipboardValue='PRIVATE CLIPBOARD FIXTURE',writes=0;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{try{
 await app.whenReady();report.phase='ready';save();
 server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Public clipboard source</title><p>Public receipt</p>');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));sourceUrl=`http://127.0.0.1:${server.address().port}/`; 
 let implementation=originalCopy;
 if(mode==='before'){const filename=path.resolve('dist/tools/native_clipboard_delivery.js'),historical=new Module(filename,module);historical.filename=filename;historical.paths=module.paths;historical._compile(fs.readFileSync(oldArg,'utf8'),filename);implementation=historical.exports.copyVerifiedNativeUrl;clipModule.readVerifiedNativeClipboard=historical.exports.readVerifiedNativeClipboard;}
 clipboard.writeText=text=>{writes++;clipboardValue=text;};clipboard.readText=()=>clipboardValue;
 const profile={id:'clipboard-boundary',partition:'persist:profile-clipboard-boundary',status:'active'};
 for(const change of ['positive','cancel','reload','close-tab','close-window']){
  owner=new BrowserWindow({show:false,width:800,height:600,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});windowId=`window-${owner.id}`;registry.bindWindow(owner,profile);assert.ok(registry.activateWindow(owner,profile));await owner.loadURL('data:text/html,<title>Owned clipboard boundary</title>');
  tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>true});
  const tabId=`boundary-${change}`;tabs.createTab(sourceUrl,profile,{id:tabId,targetWindowId:windowId,activation:'foreground'});tabs.switchToTab(tabId);const tab=tabs.getBrowserTabs().get(tabId);contents=tab.view.webContents;
  for(let i=0;(contents.isLoadingMainFrame()||contents.getURL()!==sourceUrl)&&i<1000;i++)await delay(10);assert.equal(contents.isLoadingMainFrame(),false);assert.equal(contents.getURL(),sourceUrl);
  const controller=new AbortController(),document={documentId:'boundary-document',documentGraph:'b'.repeat(64),mutationEpoch:0};
  const scope={task_id:`task-${change}`,profile_id:profile.id,window_id:windowId,tab_id:tabId,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
  const command={tool:'copy_url'},action={actionId:`copy-${change}`,actionType:'native_tool',value:JSON.stringify(command)},digest=tools.browserToolCommandDigest(command),authority={beginNativeToolAction:async()=>({schema_version:1,scope,action_id:action.actionId,command_sha256:digest,dispatch_authorized:true})};
  dispatcher=new PageToolsDispatcher();dispatcher.setAgentStatus(true,'AI');const before=writes;let guarded=false;
  clipModule.copyVerifiedNativeUrl=(url,adapter,current,policy,finalCheck)=>implementation(url,adapter,async()=>{
   const valid=await current();
   if(!guarded){guarded=true;
    if(change==='cancel')queueMicrotask(()=>controller.abort());
    if(change==='reload')await new Promise(resolve=>{contents.once('did-start-navigation',resolve);contents.reload();});
    if(change==='close-tab')await new Promise(resolve=>{contents.once('destroyed',resolve);contents.close();});
    if(change==='close-window')await new Promise(resolve=>{owner.once('closed',resolve);owner.destroy();});
   }
   return valid;
  },policy,finalCheck);
  const result=await dispatcher.executeTaskTool({context:{scope,available_tools:['copy_url'],scoped_tabs:[tabId]},action,authority,document,signal:controller.signal,isCurrent:()=>true,clipboardCopy:{isAllowed:()=>true}});await dispatcher.waitForNativeClipboardIdle();
  assert.ok(guarded);const effectWrites=writes-before;assert.equal(effectWrites,change==='positive'?1:expectedWrites);
  if(change==='positive'){assert.equal(result.executionStatus,'dispatched');assert.equal(clipboardValue,sourceUrl);const readback=await dispatcher.observeTaskTool({before:scope,actionId:action.actionId,commandSha256:digest,readDocument:async()=>document});assert.deepEqual(readback.state,{kind:'clipboard_url',matches:true});}
  else assert.notEqual(result.executionStatus,'succeeded');
  report.cases.push({change,passed:true,effectWrites,executionStatus:result.executionStatus,actualOsClipboard:false});report.phase=change;save();controller.abort();await dispatcher.waitForNativeClipboardIdle();
  if(!contents.isDestroyed()){contents.close();}tabs.resetBrowserTabsForTests();if(!owner.isDestroyed())owner.destroy();registry.clear();dispatcher.setAgentStatus(false,'USER');await delay(20);
 }
 report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 clipModule.copyVerifiedNativeUrl=originalCopy;clipModule.readVerifiedNativeClipboard=originalReadback;clipboard.writeText=originalWrite;clipboard.readText=originalRead;
 try{if(dispatcher){dispatcher.setAgentStatus(false,'USER');await dispatcher.waitForNativeClipboardIdle();}if(contents&&!contents.isDestroyed())contents.close();if(owner&&!owner.isDestroyed())owner.destroy();tabs.resetBrowserTabsForTests();registry.clear();}catch(error){report.cleanupError=String(error);report.passed=false;process.exitCode=1;}
 server?.closeAllConnections();if(server?.listening)await new Promise(resolve=>server.close(resolve));
 report.frozenInputsUnchanged=Object.entries(frozen).every(([p,h])=>sha(p)===h);if(!report.frozenInputsUnchanged){report.passed=false;process.exitCode=1;}report.phase='terminal';save();console.log(JSON.stringify({passed:report.passed,mode,cases:report.cases.length,error:report.error}));app.exit(process.exitCode||0);
}})();
