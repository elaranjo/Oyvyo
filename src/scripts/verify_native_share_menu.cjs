/* Real macOS ShareMenu popup/closure through shared manual service. No service
 * or destination is selected; programmatic menu dismissal is not proof of send. */
const {app,BrowserWindow,ShareMenu,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
assert.ok(process.env.OYVYO_SHARE_MENU_REPORT_DIR);const out=path.resolve(process.env.OYVYO_SHARE_MENU_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-share-menu-'));app.setPath('userData',root);
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry'),{pageToolsDispatcher:dispatcher}=require('../../dist/tools/page_tools_dispatcher');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,process.execPath,'src/tools/native_page_share.ts','src/tools/page_tools_dispatcher.ts','src/tools/native_export_capture.ts','src/core/bounded_capture.ts','src/main/agent_shutdown_barrier.ts','dist/tools/native_page_share.js','dist/tools/page_tools_dispatcher.js','dist/tools/native_export_capture.js','dist/core/bounded_capture.js','dist/main/agent_shutdown_barrier.js'];
const report={schemaVersion:1,passed:false,platform:process.platform,arch:process.arch,electron:process.versions.electron,actualElectronShareMenu:true,actualSharedManualDispatcher:true,destinationSelected:false,deliveryAttested:false,programmaticDismissal:true,renderedMenuVerified:false,agentExecutor:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.isAbsolute(p)&&p.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),p):p,sha(p)])),cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');let owner,server,currentMenu,popupCalls=0,closeCalls=0,callbacks=0;
const originalPopup=ShareMenu?.prototype.popup,originalClose=ShareMenu?.prototype.closePopup;
const wait=async test=>{const end=Date.now()+5000;while(Date.now()<end){if(await test())return;await new Promise(resolve=>setTimeout(resolve,10));}throw new Error('Share-menu fixture deadline');};
(async()=>{try{
 assert.equal(process.platform,'darwin');assert.equal(typeof ShareMenu,'function');await app.whenReady();
 server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Public sharing fixture</title><h1>Public share receipt</h1>');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const profile={id:'share-native',name:'Public share fixture',partition:'persist:profile-share-native',status:'active'},url=`http://127.0.0.1:${server.address().port}/public`;
 owner=new BrowserWindow({show:true,width:700,height:480,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});registry.bindWindow(owner,profile);assert.ok(registry.activateWindow(owner,profile));await owner.loadURL('data:text/html,<title>Public share owner</title>');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===`window-${owner.id}`?owner:null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>false});
 const id=tabs.createTab(url,profile,{id:'share-tab',targetWindowId:`window-${owner.id}`,activation:'foreground'});tabs.switchToTab(id);const tab=tabs.getBrowserTabs().get(id),contents=tab.view.webContents;await wait(()=>!contents.isLoadingMainFrame());owner.focus();
 ShareMenu.prototype.popup=function(options){assert.equal(options.window,owner);popupCalls++;currentMenu=this;originalPopup.call(this,{...options,callback:()=>{callbacks++;options.callback?.();}});setTimeout(()=>{if(callbacks<popupCalls)this.closePopup(owner);},100);};
 ShareMenu.prototype.closePopup=function(window){assert.equal(window,owner);closeCalls++;return originalClose.call(this,window);};
 const scope={task_id:'share-task',profile_id:profile.id,tab_id:id,window_id:`window-${owner.id}`,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
 assert.equal(dispatcher.getTaskToolContractCapabilities(scope).capabilities.find(c=>c.tool==='share_page').available,true);assert.equal(dispatcher.getTaskToolExecutionCapabilities(scope).capabilities.find(c=>c.tool==='share_page').available,false);
 const pending=dispatcher.executeCommand('share-page',contents);let timeout;const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Real native share callback not received')),5000);});let result;try{result=await Promise.race([pending,deadline]);}finally{clearTimeout(timeout);}
 await dispatcher.waitForNativeShareIdle();assert.equal(popupCalls,1);assert.equal(callbacks,1);assert.equal(result.status,'error');assert.deepEqual(result.data,{state:'closed_unconfirmed',menuOpened:true,menuClosed:true,deliveryConfirmed:false});assert.ok(!JSON.stringify(result).includes(url));
 report.cases.push({kind:'actual-native-menu-closed-without-delivery-proof',passed:true,callbackReceived:true,notReportedAsShared:true,taskExecutionStillUnavailable:true});
 dispatcher.setAgentStatus(true,'AI');assert.equal((await dispatcher.executeCommand('share-page',contents)).status,'error');assert.equal(popupCalls,1);dispatcher.setAgentStatus(false,'USER');report.cases.push({kind:'manual-blocked-during-agent',passed:true,noPopup:true});
 assert.equal((await dispatcher.executeCommand('share-page',contents,{url:'https://foreign.test/'})).status,'error');assert.equal(popupCalls,1);report.cases.push({kind:'foreign-payload-blocked',passed:true,noPopup:true});
 report.nativePopupCalls=popupCalls;report.nativeCloseCalls=closeCalls;report.nativeCallbacks=callbacks;report.ownerWasVisible=owner.isVisible();report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 try{if(currentMenu&&owner&&!owner.isDestroyed())originalClose.call(currentMenu,owner);}catch{}
 if(ShareMenu){ShareMenu.prototype.popup=originalPopup;ShareMenu.prototype.closePopup=originalClose;}
 try{for(const tab of [...tabs.getBrowserTabs().values()])if(!tab.view.webContents.isDestroyed())tab.view.webContents.close();if(owner&&!owner.isDestroyed())owner.destroy();}catch(error){report.cleanupError=String(error.message);process.exitCode=1;}
 if(server)await new Promise(resolve=>server.close(resolve));registry.clear();report.ownerDestroyed=!owner||owner.isDestroyed();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');fs.rmSync(root,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error,popupCalls,callbacks}));app.exit(process.exitCode||0);
}})();
