/* Actual Electron page capture, shared manual service and filesystem delivery.
 * Picker results are fixtures. No agent executor/chat/model/OS chooser proof. */
const {app,BrowserWindow,dialog,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
assert.ok(process.env.OYVYO_PAGE_DELIVERY_REPORT_DIR);const out=path.resolve(process.env.OYVYO_PAGE_DELIVERY_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-native-page-'));app.setPath('userData',root);
const {readVerifiedNativePage}=require('../../dist/tools/native_page_delivery');
const {agentShutdownBarrier}=require('../../dist/main/agent_shutdown_barrier');
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry'),{pageToolsDispatcher:dispatcher}=require('../../dist/tools/page_tools_dispatcher');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),python=process.env.OYVYO_PAGE_PYTHON_BIN||'/usr/bin/python3';assert.ok(fs.existsSync(python));
const files=[python,'src/tools/native_page_delivery.ts','src/tools/page_tools_dispatcher.ts','src/tools/native_file_delivery.ts','src/main/tabs.ts','dist/tools/native_page_delivery.js','dist/tools/page_tools_dispatcher.js','dist/tools/native_file_delivery.js','dist/main/tabs.js','src/tools/native_export_capture.ts','dist/tools/native_export_capture.js','src/core/bounded_capture.ts','dist/core/bounded_capture.js','src/main/agent_shutdown_barrier.ts','dist/main/agent_shutdown_barrier.js',__filename];
const report={schemaVersion:1,platform:process.platform,arch:process.arch,passed:false,actualElectronCapture:true,actualSharedDispatcher:true,actualFilesystemReadback:true,saveDialogResultFixture:true,actualOsDialog:false,agentExport:false,modelInference:false,installedApp:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.isAbsolute(p)&&p.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),p):p,sha(p)])),cases:[],captureLayouts:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');let owner,tab,reader,server,oldDialog=dialog.showSaveDialog;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
const wait=async test=>{const end=Date.now()+10000;while(Date.now()<end){if(await test())return;await new Promise(r=>setTimeout(r,10));}throw new Error('Page fixture deadline');};
(async()=>{try{
 await app.whenReady();server=http.createServer((request,response)=>{
  if(request.url==='/style.css'){response.setHeader('content-type','text/css');response.end('body { color: rgb(16, 96, 64); }');return;}
  if(request.url==='/pixel.png'){response.setHeader('content-type','image/png');response.end(pixel);return;}
  response.setHeader('content-type','text/html; charset=utf-8');response.end('<!doctype html><html><head><title>Public page export</title><link rel="stylesheet" href="/style.css"></head><body><h1>Public page receipt 37</h1><img id="pixel" src="/pixel.png"></body></html>');
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 const profile={id:'page-fixture',name:'Public page fixture',partition:'persist:profile-page-fixture',status:'active',isDefault:true};
 owner=new BrowserWindow({show:false,width:800,height:600,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});registry.bindWindow(owner,profile);assert.ok(registry.activateWindow(owner,profile));await owner.loadURL('data:text/html,<title>Page owner</title>');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===`window-${owner.id}`?owner:null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>false});
 const id=tabs.createTab(endpoint,profile,{id:'page-tab',targetWindowId:`window-${owner.id}`,activation:'foreground'});tabs.switchToTab(id);tab=tabs.getBrowserTabs().get(id);const contents=tab.view.webContents;await wait(()=>!contents.isLoadingMainFrame());await wait(async()=>await contents.executeJavaScript('document.getElementById("pixel")?.complete'));
 report.sourceGroundTruth=await contents.executeJavaScript('({text:document.body.innerText,color:getComputedStyle(document.body).color,imageWidth:document.getElementById("pixel")?.naturalWidth??0})');assert.ok(report.sourceGroundTruth.text.includes('Public page receipt 37'));assert.equal(report.sourceGroundTruth.color,'rgb(16, 96, 64)');assert.equal(report.sourceGroundTruth.imageWidth,1);report.sourceGroundTruth.pixelSha256=crypto.createHash('sha256').update(pixel).digest('hex');
 reader=new BrowserWindow({show:false,webPreferences:{partition:'native-page-readback',sandbox:true,contextIsolation:true,nodeIntegration:false}});let blockedRequests=0;
 reader.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_request,callback)=>{blockedRequests++;callback({cancel:true});});
 let mode='deliver',destination='',captures=0,dialogCalls=0,releasePicker,pickerHeld=false,releaseCapture,captureHeld=false;
 const exportsRoot=path.join(root,'exports');fs.mkdirSync(exportsRoot);const nativeSave=contents.savePage.bind(contents);
 dialog.showSaveDialog=async window=>{assert.equal(window,owner);dialogCalls++;if(mode==='navigate-picker'){pickerHeld=true;await new Promise(resolve=>{releasePicker=resolve;});}return mode==='cancel'?{canceled:true}:{canceled:false,filePath:destination};};
 contents.savePage=async(file,format)=>{captures++;await nativeSave(file,format);report.captureLayouts.push({format,names:fs.readdirSync(path.dirname(file)).sort()});if(mode==='navigate-capture'){captureHeld=true;await new Promise(resolve=>{releaseCapture=resolve;});}};
 dispatcher.setAgentStatus(false,'USER');
 for(const format of ['HTMLOnly','HTMLComplete','MHTML']){
  const parent=path.join(exportsRoot,format);fs.mkdirSync(parent);destination=path.join(parent,format==='MHTML'?'selected.mhtml':'selected.html');
  fs.writeFileSync(destination,'ORIGINAL');fs.mkdirSync(path.join(parent,'selected_files'));fs.writeFileSync(path.join(parent,'selected_files','preserve.txt'),'PRESERVE');
  const result=await dispatcher.executeCommand('save-page',contents,{format});assert.equal(result.status,'success',JSON.stringify(result));const receipt=result.data.delivery;
  assert.equal(receipt.status,'delivered');assert.equal(receipt.format,format);assert.equal(receipt.bytes,fs.statSync(destination).size);assert.equal(receipt.sha256,sha(destination));assert.ok(!JSON.stringify(receipt).includes(destination));assert.equal(fs.readFileSync(path.join(parent,'selected_files','preserve.txt'),'utf8'),'PRESERVE');assert.ok(!fs.readdirSync(parent).some(n=>n.startsWith('.oyvyo-')));
  let readback;
  if(format==='MHTML'){
   const code='import sys,json,email.policy,email.parser,hashlib\nm=email.parser.BytesParser(policy=email.policy.default).parsebytes(open(sys.argv[1],"rb").read())\nassert m.get_content_type()=="multipart/related" and m.is_multipart()\nparts=[(p.get_content_type(),p.get_payload(decode=True) or b"")for p in m.walk()if not p.is_multipart()]\nassert any(t=="text/html" and b"Public page receipt 37" in b for t,b in parts)\nassert any(t=="text/css" and b"rgb(16, 96, 64)" in b for t,b in parts)\nassert any(t=="image/png" and hashlib.sha256(b).hexdigest()==sys.argv[2]for t,b in parts)\nprint(json.dumps({"mimeParsed":True,"htmlTextPresent":True,"cssPresent":True,"imagePresent":True,"parts":[{"type":t,"bytes":len(b),"sha256":hashlib.sha256(b).hexdigest()}for t,b in parts]}))';
   readback=JSON.parse(execFileSync(python,['-c',code,destination,report.sourceGroundTruth.pixelSha256],{encoding:'utf8'}));assert.equal(receipt.assetFiles,0);
  }else{
   await reader.loadFile(destination);readback=await reader.webContents.executeJavaScript('({text:document.body.innerText,color:getComputedStyle(document.body).color,imageWidth:document.getElementById("pixel")?.naturalWidth??0})');
   assert.ok(readback.text.includes('Public page receipt 37'));if(format==='HTMLComplete'){assert.equal(readback.color,'rgb(16, 96, 64)');assert.equal(readback.imageWidth,1);assert.ok(receipt.assetFiles>=2);}else assert.equal(receipt.assetFiles,0);
   readback.httpRequestsBlocked=blockedRequests;readback.offlineHttpDenied=true;
  }
  const fresh=await readVerifiedNativePage(receipt,()=>true);assert.ok(fresh);assert.equal(fresh.format,{HTMLOnly:'html_only',HTMLComplete:'html_complete',MHTML:'mhtml'}[format]);assert.equal(fresh.bundle_sha256,receipt.bundleSha256);assert.equal(fresh.document_sha256,receipt.sha256);assert.ok(!JSON.stringify(fresh).includes(parent));
  assert.equal(await readVerifiedNativePage({...receipt},()=>true),undefined);
  fs.cpSync(parent,path.join(out,format),{recursive:true});fs.writeFileSync(path.join(out,`${format}-readback.json`),JSON.stringify(readback,null,2)+'\n');report.cases.push({kind:format,passed:true,receipt,readback,freshPageFile:fresh});
  const resourceFolder=fs.readdirSync(parent).find(name=>name.startsWith('oyvyo-page-')),target=format==='HTMLComplete'?path.join(parent,resourceFolder,fs.readdirSync(path.join(parent,resourceFolder))[0]):destination;
  const original=fs.readFileSync(target),changed=Buffer.from(original);assert.ok(changed.length>0);changed[0]^=1;fs.writeFileSync(target,changed);assert.equal(await readVerifiedNativePage(receipt,()=>true),undefined);fs.writeFileSync(target,original);assert.deepEqual(await readVerifiedNativePage(receipt,()=>true),fresh);report.cases.at(-1).freshMutationRejected=true;report.cases.at(-1).restoredBytesReadAgain=true;
 }
 mode='cancel';destination=path.join(exportsRoot,'cancel.html');const before=captures;assert.equal((await dispatcher.executeCommand('save-page',contents)).status,'cancelled');assert.equal(captures,before);report.cases.push({kind:'picker-cancel-fixture',passed:true,noCapture:true});
 for(const phase of ['picker','capture']){
  mode=`navigate-${phase}`;pickerHeld=false;captureHeld=false;destination=path.join(exportsRoot,`must-not-exist-${phase}.html`);const generation=tab.documentGeneration,url=contents.getURL(),beforeCaptures=captures;let returned=false;
  const pending=dispatcher.executeCommand('save-page',contents,{format:'HTMLComplete'}).then(result=>{returned=true;return result;});await wait(()=>phase==='picker'?pickerHeld:captureHeld);
  contents.reload();await wait(()=>tab.documentGeneration>generation&&!contents.isLoadingMainFrame());assert.equal(contents.getURL(),url);
  let drain,teardownObserved=false,pendingOwnershipVerified=false;
  if(phase==='capture'){
   await wait(()=>returned);const retired=await pending;assert.equal(retired.status,'error');assert.equal(retired.data.nativeExportPending,true);assert.equal(fs.existsSync(destination),false);
   assert.ok(fs.readdirSync(exportsRoot).some(n=>n.startsWith('.oyvyo-page-')));
   const calls=dialogCalls,captureCalls=captures;assert.equal((await dispatcher.executeCommand('save-page',contents)).status,'error');assert.equal(dialogCalls,calls);assert.equal(captures,captureCalls);
   const pendingScope={task_id:'pending-page',profile_id:profile.id,window_id:`window-${owner.id}`,tab_id:id,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
   assert.equal(dispatcher.getTaskToolExecutionCapabilities(pendingScope,false,false,false,false,false,true).capabilities.find(c=>c.tool==='save_pdf').available,false);
   drain=agentShutdownBarrier.runAfterScopeDrain({profileId:profile.id,partition:profile.partition,windowId:`window-${owner.id}`},async()=>{assert.ok(!fs.readdirSync(exportsRoot).some(n=>n.startsWith('.oyvyo-page-')));teardownObserved=true;},5000);
   await Promise.resolve();assert.equal(teardownObserved,false);pendingOwnershipVerified=true;releaseCapture();
  }else releasePicker();
  const result=await pending;assert.equal(result.status,'error');await dispatcher.waitForNativeExportIdle(contents);if(drain)await drain;
  assert.equal(fs.existsSync(destination),false);assert.equal(captures-beforeCaptures,phase==='picker'?0:1);assert.ok(!fs.readdirSync(exportsRoot).some(n=>n.startsWith('.oyvyo-')||n.startsWith('oyvyo-page-')));
  report.cases.push({kind:`same-url-reload-during-${phase}`,passed:true,noDestinationWritten:true,noStagingRemaining:true,...(phase==='capture'?{returnedBeforeNativeSettled:true,replacementWhilePendingBlocked:true,profileTeardownWaitedForCleanup:teardownObserved,pendingOwnershipVerified}:{})});
 }
 const scope={task_id:'page-scope',profile_id:profile.id,window_id:`window-${owner.id}`,tab_id:id,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};assert.equal(dispatcher.getTaskToolExecutionCapabilities(scope,false,false,false,false,false,true).capabilities.find(c=>c.tool==='save_page').available,false);assert.equal(dispatcher.getTaskToolExecutionCapabilities(scope,false,false,false,false,false,false,true).capabilities.find(c=>c.tool==='save_page').available,true);report.pageExportRequiresExplicitHostOptIn=true;
 report.nativeCaptures=captures;report.dialogFixtureCalls=dialogCalls;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 dialog.showSaveDialog=oldDialog;try{if(reader&&!reader.isDestroyed())reader.destroy();for(const current of [...tabs.getBrowserTabs().values()])if(!current.view.webContents.isDestroyed())current.view.webContents.close();if(owner&&!owner.isDestroyed())owner.destroy();}catch(error){report.cleanupError=String(error.message);process.exitCode=1;}
 if(server)await new Promise(resolve=>server.close(resolve));report.ownerDestroyed=!owner||owner.isDestroyed();report.readerDestroyed=!reader||reader.isDestroyed();registry.clear();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');fs.rmSync(root,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error,captureLayouts:report.captureLayouts}));app.exit(process.exitCode||0);
}})();
