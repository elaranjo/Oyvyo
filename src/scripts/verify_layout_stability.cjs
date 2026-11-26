/* Real Chromium CSS geometry/scroll and production BrowserManager/AgentWorld.
 * Scripted animations are fixtures; no model or chat/release acceptance. */
const {app,BrowserWindow,WebContentsView}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
assert.ok(process.env.OYVYO_LAYOUT_REPORT_DIR);const out=path.resolve(process.env.OYVYO_LAYOUT_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'results.json')));
const managerPath=path.resolve(process.env.OYVYO_LAYOUT_MANAGER_PATH||'dist/core/browser_manager.js');
// A preserved predecessor is loaded with the same production dependency base.
const loaded=new Module(path.resolve('dist/core/browser_manager.js'),module);loaded.filename=loaded.id;loaded.paths=Module._nodeModulePaths(path.dirname(loaded.filename));loaded._compile(fs.readFileSync(managerPath,'utf8'),loaded.filename);
const {BrowserManager}=loaded.exports,{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,managerPath,process.execPath,'src/core/browser_manager.ts','src/core/layout_stability.ts','src/core/bounded_capture.ts','src/core/agent_world.ts','dist/core/bounded_capture.js','dist/core/agent_world.js'];
if(fs.existsSync('dist/core/layout_stability.js'))files.push('dist/core/layout_stability.js');
const report={schemaVersion:1,passed:false,actualChromiumGeometry:true,actualBrowserManager:true,scriptedAnimationFixture:true,fixtureCompositorPump:true,models:false,chatUi:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),path.resolve(p)),sha(p)])),cases:[]};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-layout-stability-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
for(const flag of ['disable-backgrounding-occluded-windows','disable-renderer-backgrounding','disable-background-timer-throttling'])app.commandLine.appendSwitch(flag);
let window,view,manager,ownedContents;
(async()=>{try{
 await app.whenReady();const context={id:'layout-fixture',partition:'layout-fixture',status:'active',isDefault:true,name:'Public layout fixture'};
 window=new BrowserWindow({show:true,width:640,height:480,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 view=new WebContentsView({webPreferences:{partition:context.partition,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});window.contentView.addChildView(view);view.setBounds({x:0,y:0,width:640,height:440});
 ownedContents=view.webContents;
 await window.loadURL('data:text/html,<title>Layout fixture owner</title>');window.contentView.removeChildView(view);window.contentView.addChildView(view);view.setVisible(true);window.show();window.focus();app.focus({steal:true});view.webContents.focus();
 registry.bindWindow(window,context);registry.bindWebContents(view.webContents,context);registry.activateWindow(window,context);
 manager=new BrowserManager();
 for(const mode of ['stable','continuous-transform','finite-transform','scrolling','node-replacement','sample-limit','page-spoof']){
  await view.webContents.loadURL('data:text/html,'+encodeURIComponent('<!doctype html><style>body{margin:0}#box{width:40px;height:40px;background:green}#scroller{width:100px;height:80px;overflow:auto}#content{height:2000px}</style><title>Public layout fixture</title><div id=box></div><div id=scroller><div id=content>Public rows</div></div>'));
  window.contentView.removeChildView(view);window.contentView.addChildView(view);view.setVisible(true);window.show();window.focus();view.webContents.focus();
  let ready=false;const readyUntil=performance.now()+5000;
  while(!ready&&performance.now()<readyUntil){try{ready=!(await view.webContents.capturePage()).isEmpty();}catch{}if(!ready)await new Promise(resolve=>setTimeout(resolve,25));}
  assert.ok(ready,'Compositor ready before layout probe');
  assert.ok(await manager.attachToWebContents(view.webContents,'layout-tab'));
  const setup=await view.webContents.executeJavaScript(`(() => {
   const mode=${JSON.stringify(mode)},box=document.getElementById('box'),scroller=document.getElementById('scroller');
   window.fixtureFrames=0;window.fixtureStarted=performance.now();
   if(mode==='sample-limit'){for(let i=0;i<2050;i++)document.body.appendChild(document.createElement('i'));}
   if(mode==='page-spoof'){window.requestAnimationFrame=callback=>{callback();return 1};Element.prototype.getBoundingClientRect=()=>({x:0,y:0,width:0,height:0});}
   const animate=()=>{window.fixtureFrames++;
    if(mode==='continuous-transform'||(mode==='finite-transform'&&performance.now()-window.fixtureStarted<300))box.style.transform='translateX('+(window.fixtureFrames%80)+'px)';
    if(mode==='scrolling')scroller.scrollTop=window.fixtureFrames%100;
    if(mode==='node-replacement'){const old=document.getElementById('box');old.replaceWith(old.cloneNode(true));}
    requestAnimationFrame(animate);
   };
   if(mode!=='page-spoof')requestAnimationFrame(animate);
   return {mode};
  })()`);
  // This isolated fixture's compositor otherwise stops scheduling RAF after
  // four frames on the current desktop. Native reads keep its surface active;
  // they are a harness condition, never screenshot I/O in the product waiter.
  let pumping=false,pending=Promise.resolve(),pumpedFrames=0;
  const pump=setInterval(()=>{if(pumping)return;pumping=true;pending=view.webContents.capturePage().then(()=>{pumpedFrames++;}).catch(()=>{}).finally(()=>{pumping=false;});},25);
  const started=performance.now();let stable;
  try{stable=await manager.waitForLayoutStability(650);}finally{clearInterval(pump);await pending;}
  const elapsedMs=performance.now()-started;
  const diagnostic=await view.webContents.executeJavaScript('(()=>{const r=document.getElementById("box").getBoundingClientRect();return {frames:window.fixtureFrames,age:performance.now()-window.fixtureStarted,visibility:document.visibilityState,rect:{x:r.x,y:r.y,width:r.width,height:r.height}}})()');
  const expected=['stable','finite-transform','page-spoof'].includes(mode),row={mode,stable,expected,elapsedMs,passed:stable===expected,setup,diagnostic,pumpedFrames};report.cases.push(row);
  assert.equal(stable,expected,mode+': frame count must not substitute for measured geometry');
  if(mode==='finite-transform')assert.ok(elapsedMs>=250,'Finite transition must finish before stability');
  assert.ok(elapsedMs<2500,'Wait remains bounded, including incomplete sampling');
 }
 report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 try{await manager?.disconnect();if(view&&!view.webContents.isDestroyed()){const closed=new Promise(resolve=>view.webContents.once('destroyed',resolve));view.webContents.close();await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,2000))]);}if(window&&!window.isDestroyed())window.destroy();}catch(error){report.cleanupError=String(error.message);process.exitCode=1;}
 report.closedNativeSurfaces=(!window||window.isDestroyed())&&(!ownedContents||ownedContents.isDestroyed());fs.rmSync(root,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,closedNativeSurfaces:report.closedNativeSurfaces}));app.exit(process.exitCode||0);
}})();
