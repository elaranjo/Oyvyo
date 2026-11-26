/* Real macOS save sheet and CUA input; production manual PDF dispatcher.
 * Public fixture only. Does not attest agent planning, consent, or release. */
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const out=path.resolve(process.env.OYVYO_NATIVE_DIALOG_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-public-dialog-'));app.setPath('userData',path.join(root,'profile'));app.on('window-all-closed',()=>{});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,'dist/main/tabs.js','dist/tools/page_tools_dispatcher.js','dist/tools/native_file_delivery.js','src/main/tabs.ts','src/tools/page_tools_dispatcher.ts','src/tools/native_file_delivery.ts'];
const report={passed:false,temporaryRoot:root,actualOsDialog:true,actualProductionManualDispatcher:true,actualAgent:false,actualModel:false,acceptance:'not-attested',cases:[],frozenSha256:Object.fromEntries(files.map(p=>[p,sha(p)]))};
const save=()=>fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');save();
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry'),{pageToolsDispatcher:dispatcher}=require('../../dist/tools/page_tools_dispatcher');
let owner,contents,prints=0;
const wait=async check=>{const end=Date.now()+300000;while(!await check()){assert(Date.now()<end,'Declared native dialog deadline');await new Promise(r=>setTimeout(r,50));}};
(async()=>{try{
 await app.whenReady();const profile={id:'public-native-dialog',partition:'persist:public-native-dialog',status:'active'};
 owner=new BrowserWindow({show:true,width:800,height:600,title:'Aether public PDF dialog verification',webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 registry.bindWindow(owner,profile);assert(registry.activateWindow(owner,profile));await owner.loadURL('data:text/html,<title>Aether public PDF dialog verification</title><h1>Public PDF verification</h1>');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===`window-${owner.id}`?owner:null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>false});
 const id=tabs.createTab('data:text/html,'+encodeURIComponent('<title>Public receipt</title><h1>Public receipt</h1><p>Public export amount: 37 units.</p>'),profile,{id:'public-dialog-tab',targetWindowId:`window-${owner.id}`,activation:'foreground'});tabs.switchToTab(id);const tab=tabs.getBrowserTabs().get(id);contents=tab.view.webContents;await wait(()=>!contents.isLoadingMainFrame());
 const print=contents.printToPDF.bind(contents);contents.printToPDF=options=>{prints++;return print(options);};dispatcher.setAgentStatus(false,'USER');owner.show();owner.focus();
 for(const mode of ['save','cancel','source-retired']){
  const destination=path.join(root,`${mode}.pdf`),before=prints;report.pending={mode,destination};save();
  const pending=dispatcher.executeCommand('print-to-pdf',contents,{printBackground:true});
  if(mode==='source-retired'){
   // Explicit test trigger only; CUA observes the real sheet before creating it.
   await wait(()=>fs.existsSync(path.join(out,'retire-source')));const generation=tab.documentGeneration;contents.reload();await wait(()=>tab.documentGeneration>generation&&!contents.isLoadingMainFrame());report.sourceRetiredWhilePicker=true;save();
  }
  const result=await pending;
  if(mode==='save'){
   assert.equal(result.status,'success',JSON.stringify(result));assert(fs.existsSync(destination));assert.equal(prints-before,1);const receipt=result.data.delivery;assert.equal(receipt.status,'delivered');assert.equal(receipt.sha256,sha(destination));
   const text=execFileSync('/opt/homebrew/bin/pdftotext',[destination,'-'],{encoding:'utf8'});assert(text.includes('Public export amount: 37 units.'));fs.copyFileSync(destination,path.join(out,'public-receipt.pdf'));report.cases.push({mode,passed:true,receipt,actualFileParsed:true});
  }else{assert.equal(result.status,mode==='cancel'?'cancelled':'error',JSON.stringify(result));assert.equal(prints,before);assert(!fs.existsSync(destination));report.cases.push({mode,passed:true,noCapture:true,noDestination:true});}
  delete report.pending;save();
 }
 assert.deepEqual(fs.readdirSync(root).filter(p=>p.endsWith('.pdf')),['save.pdf']);report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 if(contents&&!contents.isDestroyed())contents.close();if(owner&&!owner.isDestroyed())owner.destroy();registry.clear();report.frozenInputsUnchanged=Object.entries(report.frozenSha256).every(([p,h])=>sha(p)===h);save();app.exit(process.exitCode||0);
}})();
