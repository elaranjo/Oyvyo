/* Actual Chromium/CDP waiters, controlled cancellation timing. No models or
 * claim that abort forcibly terminates an already submitted renderer request. */
const {app,BrowserWindow,WebContentsView}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
assert.ok(process.env.OYVYO_STABILITY_REPORT_DIR);const out=path.resolve(process.env.OYVYO_STABILITY_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'results.json')));
const managerPath=path.resolve(process.env.OYVYO_STABILITY_MANAGER_PATH||'dist/core/browser_manager.js');
const loaded=new Module(path.resolve('dist/core/browser_manager.js'),module);loaded.filename=loaded.id;loaded.paths=Module._nodeModulePaths(path.dirname(loaded.filename));loaded._compile(fs.readFileSync(managerPath,'utf8'),loaded.filename);
const {BrowserManager}=loaded.exports,{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,managerPath,process.execPath,'src/core/browser_manager.ts','src/core/browser_task_runtime.ts','src/agents/task_contracts.ts','src/core/layout_stability.ts','src/core/bounded_capture.ts','dist/core/layout_stability.js','dist/core/bounded_capture.js','dist/core/agent_world.js'];
const report={schemaVersion:1,passed:false,actualChromiumCdp:true,controlledCancellation:true,models:false,chatUi:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),path.resolve(p)),sha(p)]))};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-stability-cancel-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});for(const flag of ['disable-backgrounding-occluded-windows','disable-renderer-backgrounding'])app.commandLine.appendSwitch(flag);
let window,view,contents,manager;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{try{
 await app.whenReady();const context={id:'stability-cancel',partition:'stability-cancel',status:'active',isDefault:true,name:'Public cancellation fixture'};
 window=new BrowserWindow({show:true,width:640,height:480,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});view=new WebContentsView({webPreferences:{partition:context.partition,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});contents=view.webContents;window.contentView.addChildView(view);view.setBounds({x:0,y:0,width:640,height:440});
 await window.loadURL('data:text/html,<title>Cancellation fixture owner</title>');await contents.loadURL('data:text/html,'+encodeURIComponent('<title>Public cancellation fixture</title><p id=state>Public state</p><script>window.mutations=0;window.mutationTimer=setInterval(()=>{document.getElementById("state").textContent="Public state "+(++window.mutations)},10)</script>'));window.contentView.removeChildView(view);window.contentView.addChildView(view);view.setVisible(true);window.show();window.focus();contents.focus();
 registry.bindWindow(window,context);registry.bindWebContents(contents,context);registry.activateWindow(window,context);manager=new BrowserManager();assert.ok(await manager.attachToWebContents(contents,'stability-tab'));
 let layoutCalls=0;const original=manager.waitForLayoutStability.bind(manager);manager.waitForLayoutStability=(...args)=>{layoutCalls++;return original(...args);};
 const controller=new AbortController(),started=performance.now();const waiting=manager.waitForStability({timeoutMs:2000,signal:controller.signal});
 const abort=setTimeout(()=>controller.abort(),100);let stable;try{stable=await waiting;}finally{clearTimeout(abort);}
 report.composite={stable,elapsedMs:performance.now()-started,layoutCalls,mutations:await contents.executeJavaScript('window.mutations')};
 assert.equal(stable,false);assert.ok(report.composite.mutations>0);assert.ok(report.composite.elapsedMs<600,'Cancel must not wait for the full native stabilization deadline');assert.equal(layoutCalls,0);
 // Child reads retain their existing bounded native deadlines. Drain those
 // receipts before closing; cancellation must not admit a later layout phase.
 await delay(2100);assert.equal(layoutCalls,0);await contents.executeJavaScript('clearInterval(window.mutationTimer)');
 const stopped=new AbortController();stopped.abort();assert.equal(await manager.waitForStability({timeoutMs:2000,signal:stopped.signal}),false);assert.equal(layoutCalls,0);
 const direct=new AbortController(),directStarted=performance.now();const run=original(650,direct.signal);const stop=setTimeout(()=>direct.abort(),20);try{assert.equal(await run,false);}finally{clearTimeout(stop);}
 report.layoutCancelElapsedMs=performance.now()-directStarted;assert.ok(report.layoutCancelElapsedMs<400);
 // A still-running renderer receipt is not evidence of resource release.
 report.noForcedRendererTermination=true;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 try{await manager?.disconnect();if(contents&&!contents.isDestroyed()){const closed=new Promise(resolve=>contents.once('destroyed',resolve));contents.close();await Promise.race([closed,delay(2000)]);}if(window&&!window.isDestroyed())window.destroy();}catch(error){report.cleanupError=String(error.message);process.exitCode=1;}
 report.closedNativeSurfaces=(!window||window.isDestroyed())&&(!contents||contents.isDestroyed());fs.rmSync(root,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,closedNativeSurfaces:report.closedNativeSurfaces,composite:report.composite}));app.exit(process.exitCode||0);
}})();
