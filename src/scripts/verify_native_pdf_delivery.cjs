/* Actual Electron printToPDF/shared dispatcher/filesystem. Native picker result
 * is an explicit fixture; no agent, model, OS-dialog or installed-app claim. */
const {app,BrowserWindow,dialog,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
assert.ok(process.env.OYVYO_PDF_DELIVERY_REPORT_DIR);const out=path.resolve(process.env.OYVYO_PDF_DELIVERY_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-native-pdf-'));app.setPath('userData',root);
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry'),{pageToolsDispatcher:dispatcher}=require('../../dist/tools/page_tools_dispatcher');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const pdfinfo=process.env.OYVYO_PDFINFO_BIN||'/opt/homebrew/bin/pdfinfo',pdftotext=process.env.OYVYO_PDFTOTEXT_BIN||'/opt/homebrew/bin/pdftotext';
assert.ok(fs.existsSync(pdfinfo)&&fs.existsSync(pdftotext));
const files=[pdfinfo,pdftotext,'src/tools/native_file_delivery.ts','src/tools/page_tools_dispatcher.ts','src/main/tabs.ts','dist/tools/native_file_delivery.js','dist/tools/page_tools_dispatcher.js','dist/main/tabs.js',__filename];
const report={schemaVersion:1,platform:process.platform,arch:process.arch,passed:false,actualElectronPdf:true,actualSharedDispatcher:true,actualFilesystemReadback:true,saveDialogResultFixture:true,actualOsDialog:false,agentExport:false,modelInference:false,mainChat:false,installedApp:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.isAbsolute(p)&&p.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),p):p,sha(p)])),cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');let owner,tab,oldDialog=dialog.showSaveDialog;
const wait=async test=>{const end=Date.now()+10000;while(Date.now()<end){if(await test())return;await new Promise(r=>setTimeout(r,10));}throw new Error('PDF fixture deadline');};
(async()=>{try{
 await app.whenReady();const profile={id:'pdf-fixture',name:'Public PDF fixture',partition:'persist:pdf-fixture',status:'active',isDefault:true};
 owner=new BrowserWindow({show:false,width:800,height:600,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 registry.bindWindow(owner,profile);assert.ok(registry.activateWindow(owner,profile));await owner.loadURL('data:text/html,<title>Public PDF owner</title>');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===`window-${owner.id}`?owner:null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>false});
 const id=tabs.createTab('data:text/html,'+encodeURIComponent('<!doctype html><title>Public PDF invoice</title><h1>Public PDF receipt</h1><p>Public export amount: 37 units.</p>'),profile,{id:'pdf-tab',targetWindowId:`window-${owner.id}`,activation:'foreground'});tabs.switchToTab(id);tab=tabs.getBrowserTabs().get(id);await wait(()=>!tab.view.webContents.isLoadingMainFrame());
 const contents=tab.view.webContents,originalPrint=contents.printToPDF.bind(contents);let prints=0,dialogCalls=0,mode='deliver',releaseCapture,captureHeld=false,releasePicker,pickerHeld=false;
 const destinationFolder=path.join(root,'exports');fs.mkdirSync(destinationFolder);let destination=path.join(destinationFolder,'selected.pdf');
 dialog.showSaveDialog=async window=>{assert.equal(window,owner);dialogCalls++;if(mode==='navigate-picker'){pickerHeld=true;await new Promise(resolve=>{releasePicker=resolve;});}return mode==='cancel'?{canceled:true}:{canceled:false,filePath:destination};};
 contents.printToPDF=async options=>{prints++;const pdf=await originalPrint(options);if(mode==='close'||mode==='navigate-capture'){captureHeld=true;await new Promise(resolve=>{releaseCapture=resolve;});}return pdf;};
 dispatcher.setAgentStatus(false,'USER');const delivered=await dispatcher.executeCommand('print-to-pdf',contents,{printBackground:true});assert.equal(delivered.status,'success',JSON.stringify(delivered));
 const body=fs.readFileSync(destination),receipt=delivered.data.delivery;assert.equal(body.subarray(0,5).toString(),'%PDF-');assert.equal(receipt.status,'delivered');assert.equal(receipt.bytes,body.length);assert.equal(receipt.sha256,sha(destination));assert.ok(!JSON.stringify(receipt).includes(destination));assert.deepEqual(fs.readdirSync(destinationFolder),['selected.pdf']);
 const info=execFileSync(pdfinfo,[destination],{encoding:'utf8'}),text=execFileSync(pdftotext,[destination,'-'],{encoding:'utf8'});assert.match(info,/Pages:\s+[1-9]/);assert.ok(text.includes('Public export amount: 37 units.'));
 fs.copyFileSync(destination,path.join(out,'delivered.pdf'));fs.writeFileSync(path.join(out,'pdfinfo.txt'),info);fs.writeFileSync(path.join(out,'extracted-text.txt'),text);
 report.cases.push({kind:'delivered',passed:true,bytes:receipt.bytes,sha256:receipt.sha256,pdfParsed:true,sourceTextPresent:true,noStagingRemaining:true});
 mode='cancel';const before=prints;assert.equal((await dispatcher.executeCommand('print-to-pdf',contents)).status,'cancelled');assert.equal(prints,before);report.cases.push({kind:'picker-cancel-fixture',passed:true,noCapture:true});
 const scope={task_id:'pdf-scope',profile_id:profile.id,window_id:`window-${owner.id}`,tab_id:id,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
 assert.equal(dispatcher.getTaskToolExecutionCapabilities(scope).capabilities.find(c=>c.tool==='save_pdf').available,false);report.agentExportDiscoveryStillDisabled=true;
 for(const phase of ['picker','capture']){
  mode=`navigate-${phase}`;captureHeld=false;pickerHeld=false;destination=path.join(destinationFolder,`navigation-${phase}-must-not-exist.pdf`);
  const beforeUrl=contents.getURL(),beforeGeneration=tab.documentGeneration,beforePrints=prints;
  const pending=dispatcher.executeCommand('print-to-pdf',contents);await wait(()=>phase==='picker'?pickerHeld:captureHeld);
  contents.reload();await wait(()=>tab.documentGeneration>beforeGeneration&&!contents.isLoadingMainFrame());assert.equal(contents.getURL(),beforeUrl);
  if(phase==='picker')releasePicker();else releaseCapture();const navigated=await pending;
  assert.equal(navigated.status,'error');assert.equal(navigated.data,undefined);assert.equal(fs.existsSync(destination),false);assert.equal(prints-beforePrints,phase==='picker'?0:1);assert.deepEqual(fs.readdirSync(destinationFolder),['selected.pdf']);
  report.cases.push({kind:`same-url-reload-during-${phase}`,passed:true,actualReload:true,sameUrl:true,generationChanged:true,noDestinationWritten:true,noStagingRemaining:true});
 }
 mode='close';destination=path.join(destinationFolder,'must-not-exist.pdf');const pending=dispatcher.executeCommand('print-to-pdf',contents);await wait(()=>captureHeld);tabs.closeTab(id);await wait(()=>contents.isDestroyed());releaseCapture();const closed=await pending;assert.equal(closed.status,'error');assert.equal(fs.existsSync(destination),false);assert.deepEqual(fs.readdirSync(destinationFolder),['selected.pdf']);
 report.cases.push({kind:'source-closed-after-native-capture',passed:true,noDestinationWritten:true,noStagingRemaining:true});report.nativePdfCaptures=prints;report.dialogFixtureCalls=dialogCalls;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 dialog.showSaveDialog=oldDialog;try{for(const current of [...tabs.getBrowserTabs().values()])if(!current.view.webContents.isDestroyed())current.view.webContents.close();if(owner&&!owner.isDestroyed())owner.destroy();}catch(error){report.cleanupError=String(error.message);process.exitCode=1;}
 report.ownerDestroyed=!owner||owner.isDestroyed();registry.clear();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');fs.rmSync(root,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error,acceptance:report.acceptance}));app.exit(process.exitCode||0);
}})();
