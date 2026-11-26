/* Actual Electron capturePage/CDP/BrowserManager; held provider response is an
 * explicit timing fixture. No models, task decisions or rendered app UI. */
const {app,BrowserWindow,WebContentsView}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {crc32}=require('node:zlib');
const {BrowserManager}=require('../../dist/core/browser_manager');
const {VisualPerceptionLayer}=require('../../dist/ai/visual_perception');
const {AGENT_PRESENTATION_SOURCE}=require('../../dist/ai/agent_presentation');
const {windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');
const out=path.resolve(process.env.OYVYO_CAPTURE_REPORT_DIR),root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-bounded-capture-'));
assert.ok(process.env.OYVYO_CAPTURE_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const files=['src/scripts/run_bounded_capture_fixture.cjs',process.execPath,'src/core/capture_png.ts','dist/core/capture_png.js','src/ai/agent_presentation.ts','src/ai/visual_perception.ts','src/ai/visual_grounding_tool.ts','dist/ai/agent_presentation.js','dist/ai/visual_perception.js','dist/ai/visual_grounding_tool.js','src/core/bounded_capture.ts','src/core/browser_manager.ts','src/core/browser_task_runtime.ts','src/agents/task_contracts.ts','src/main.ts','dist/core/bounded_capture.js','dist/core/browser_manager.js','dist/core/browser_task_runtime.js','dist/main.js',__filename];
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report={schemaVersion:1,fixtureColorProfile:app.commandLine.getSwitchValue('force-color-profile'),colorReferenceSpace:'srgb',electron:process.versions.electron,chromium:process.versions.chrome,defaultDisplayProfileAttested:false,passed:false,actualElectronNativeCapture:false,actualCdp:false,actualBrowserManager:false,providerResponseHeldFixture:true,actualNativeDriverHang:false,actualMainChatUi:false,fixtureWindowShown:true,fixtureFocus:true,models:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.isAbsolute(p)?path.relative(process.cwd(),p):p,sha(p)])),cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
for(const flag of ['disable-backgrounding-occluded-windows','disable-renderer-backgrounding','disable-background-timer-throttling'])app.commandLine.appendSwitch(flag);
app.setPath('userData',root);app.on('window-all-closed',()=>{});let window,view,manager,ownedContents,otherContents;
const wait=async check=>{const end=Date.now()+5000;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,10));}throw new Error('Fixture observation deadline');};
(async()=>{try{
 report.fixtureConfigurationValid=report.fixtureColorProfile==='srgb';
 assert.equal(report.fixtureColorProfile,'srgb','This fixed-RGB fixture requires --force-color-profile=srgb at process startup; use run_bounded_capture_fixture.cjs');
 await app.whenReady();const context={id:'bounded-capture',partition:'persist:bounded-capture',status:'active',isDefault:true,name:'Public fixture'};
 window=new BrowserWindow({show:true,width:640,height:480,webPreferences:{partition:context.partition,backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 view=new WebContentsView({webPreferences:{partition:context.partition,backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}});ownedContents=view.webContents;window.contentView.addChildView(view);view.setBounds({x:0,y:0,width:640,height:440});
 await window.loadURL('data:text/html,<title>Capture fixture owner</title>');window.contentView.removeChildView(view);window.contentView.addChildView(view);view.setVisible(true);window.show();window.focus();app.focus({steal:true});view.webContents.focus();
 registry.bindWindow(window,context);registry.bindWebContents(view.webContents,context);assert.ok(registry.activateWindow(window,context));
 await view.webContents.loadURL('data:text/html,'+encodeURIComponent('<!doctype html><title>Public capture fixture</title><div id="oyvyo-som-container-fixture" style="visibility:visible!important;background:red">Fixture presentation marker</div><dialog open id="site-dialog">Public site dialog remains visible</dialog><p id="oyvyo-virtual-cursor">Page-owned cursor ID</p><p id="oyvyo-cursor-spinner">Page-owned spinner ID</p><p>Public current document</p><canvas id=paint width=80 height=40 style="position:fixed;left:400px;top:160px"></canvas><div id=shadow style="position:fixed;left:400px;top:230px;width:80px;height:40px"></div><iframe id=frame style="position:fixed;left:400px;top:300px;width:80px;height:40px;border:0" srcdoc="<body style=margin:0;background:rgb(64,64,64)>Frame pixels</body>"></iframe><div id=dynamic style="position:fixed;left:580px;top:400px;width:20px;height:20px"></div><script>document.getElementById("paint").getContext("2d").fillStyle="rgb(0,255,0)";document.getElementById("paint").getContext("2d").fillRect(0,0,80,40);document.getElementById("shadow").attachShadow({mode:"closed"}).innerHTML="<div style=background:rgb(255,0,255);height:40px></div>";window.fixtureFrames=0;function animate(){window.fixtureFrames++;document.getElementById("dynamic").style.background=window.fixtureFrames%2?"black":"white";requestAnimationFrame(animate)}requestAnimationFrame(animate)</script>'));
 const surface={pid:process.pid,windowVisible:window.isVisible(),viewVisible:view.getVisible(),viewBounds:view.getBounds(),windowBounds:window.getContentBounds(),page:await view.webContents.executeJavaScript('({width:innerWidth,height:innerHeight,ready:document.readyState,text:document.body.innerText})')};
 fs.writeFileSync(path.join(out,'surface-diagnostic.json'),JSON.stringify(surface,null,2)+'\n');
 if(process.env.OYVYO_CAPTURE_INSPECT_SURFACE==='1'){
  const until=Date.now()+60000;while(!fs.existsSync(path.join(out,'surface-observed.json'))&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,50));
 }
 await wait(async()=>{try{const image=await view.webContents.capturePage();return !image.isEmpty()&&image.getSize().width>0;}catch{return false;}});
 manager=new BrowserManager();manager.setActiveTabProvider(()=>({tabId:'capture-tab',webContents:view.webContents}));assert.ok(await manager.attachToTab('capture-tab'));report.actualCdp=true;report.actualBrowserManager=true;
 await view.webContents.executeJavaScript("globalThis[Symbol.for('oyvyo.agent.presentation.v1')]={beginCapture(){document.body.dataset.pageSpoofCalled='yes';return 0},restoreCapture(){document.body.dataset.pageSpoofCalled='yes';return true}};window.__oyvyoCaptureOverlayStates={get(){throw new Error('page capture-store spoof')}};true");
 const layer=new VisualPerceptionLayer(manager);await layer.markInteractiveElements({renderMarkers:true,suppressCursorRestore:true,requireCurrent:true});await layer.setCursorLoading(true,350,250);
 const owned=await manager.evaluateAgent(`(()=>{const p=${AGENT_PRESENTATION_SOURCE};const cursor=p.get('cursor'),markers=p.get('markers');cursor.style.setProperty('visibility','visible','important');markers.style.setProperty('visibility','visible','important');return {cursor:cursor.id,markers:markers.id}})()`);assert.ok(owned?.cursor&&owned?.markers);
 await view.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 const presentationImage=await view.webContents.capturePage();report.actualElectronNativeCapture=true;fs.writeFileSync(path.join(out,'presentation-visible.png'),presentationImage.toPNG());
 const bitmapSamples=(image,points)=>{const bitmap=image.toBitmap(),size=image.getSize();return points.map(([x,y])=>[...bitmap.subarray((y*size.width+x)*4,(y*size.width+x)*4+4)]);};
 const resizedReference=presentationImage.resize({width:320,height:220});
 report.colorDiagnostic={original:bitmapSamples(presentationImage,[[440,180],[440,250],[440,334]]),resized:bitmapSamples(resizedReference,[[220,90],[220,125],[220,167]]),encodedReload:bitmapSamples(require('electron').nativeImage.createFromBuffer(resizedReference.toPNG()),[[220,90],[220,125],[220,167]]),canvasSource:await view.webContents.executeJavaScript('Array.from(document.getElementById("paint").getContext("2d").getImageData(40,20,1,1).data)')};
 const beforeDynamic=await view.webContents.executeJavaScript('window.fixtureFrames');
 await wait(async()=>await view.webContents.executeJavaScript('window.fixtureFrames')>beforeDynamic+2);
 const pixelEvidence=[];
 const assertPagePixels=(base64,mode)=>{
  const image=require('electron').nativeImage.createFromBuffer(Buffer.from(base64,'base64'));
  const size=image.getSize();assert.deepEqual(size,{width:320,height:220});
  // Colors are symmetric under RGBA/BGRA; NativeImage bitmap order cannot turn
  // a red/blue swap into a pass. Samples lie inside solid patch interiors.
  const bitmap=image.toBitmap();
  const samples=[{kind:'canvas',x:220,y:90,rgba:[0,255,0,255]},{kind:'closed-shadow',x:220,y:125,rgba:[255,0,255,255]},{kind:'iframe',x:220,y:167,rgba:[64,64,64,255]}];
  for(const sample of samples){const offset=(sample.y*size.width+sample.x)*4;sample.actual=[...bitmap.subarray(offset,offset+4)];sample.channelTolerance=3;assert.ok(sample.actual.every((channel,i)=>Math.abs(channel-sample.rgba[i])<=(i===3?0:sample.channelTolerance)),mode+': '+sample.kind+' '+JSON.stringify(sample.actual));}
  pixelEvidence.push({mode,samples});
 };
 const readStyles=()=>view.webContents.executeJavaScript(`({marker:document.querySelector('#oyvyo-som-container-fixture').style.visibility,priority:document.querySelector('#oyvyo-som-container-fixture').style.getPropertyPriority('visibility'),owned:document.getElementById(${JSON.stringify(owned.cursor)})?.style.visibility,ownedPriority:document.getElementById(${JSON.stringify(owned.cursor)})?.style.getPropertyPriority('visibility'),ownedMarker:document.getElementById(${JSON.stringify(owned.markers)})?.style.visibility,site:getComputedStyle(document.querySelector('#site-dialog')).visibility,pageSpoofCalled:document.body.dataset.pageSpoofCalled==='yes',siteCursor:!!document.getElementById('oyvyo-virtual-cursor'),siteSpinner:!!document.getElementById('oyvyo-cursor-spinner')})`);
 report.encodedFrameLimits=[];
 for(const mode of ['zero-width','oversized-frame']){
  const nativeImage=await view.webContents.capturePage(),valid=nativeImage.resize({width:320,height:220}).toPNG(),changed=Buffer.from(valid);
  changed.writeUInt32BE(mode==='zero-width'?0:321,16);changed.writeUInt32BE(crc32(changed.subarray(12,29)),29);
  manager.setScreenshotProvider(async()=>changed.toString('base64'));
  assert.equal(await manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024}),undefined);
  const styles=await readStyles();assert.equal(styles.owned,'visible');assert.equal(styles.ownedMarker,'visible');assert.equal(styles.site,'visible');
  manager.setScreenshotProvider(async()=>valid.toString('base64'));const next=await manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});assert.ok(next);
  report.encodedFrameLimits.push({mode,passed:true,nativeSource:true,metadataMutatedFixture:true,invalidFrameRefused:true,overlayRestored:true,freshFrameAccepted:true});
 }
 for(const mode of ['cancel','deadline','scope']){
  let release,heldSignal,calls=0,held=false;
  manager.setScreenshotProvider(async(_tab,options)=>{
   calls++;heldSignal=options.signal;const styles=await readStyles();assert.equal(styles.marker,'visible');assert.equal(styles.owned,'hidden');assert.equal(styles.ownedMarker,'hidden');assert.equal(styles.site,'visible');assert.equal(styles.pageSpoofCalled,false);
   const image=await view.webContents.capturePage(),frame=image.resize({width:320,height:220}).toPNG().toString('base64');
   if(calls===1){held=true;return new Promise(resolve=>{release=()=>resolve(frame);});}return frame;
  });
  const controller=new AbortController(),started=Date.now();
  const capture=manager.captureScreenshot('capture-tab',{signal:controller.signal,timeoutMs:mode==='deadline'?250:3000,maxWidth:320,maxHeight:220,maxBytes:1024*1024});
  await wait(()=>held);
  if(mode==='cancel')controller.abort();
  if(mode==='scope')manager.setProfileContext({...context,id:'changed-profile'});
  if(mode==='scope')release();
  const result=await capture;assert.equal(result,undefined);
  await wait(async()=>(await readStyles()).owned==='visible');const styles=await readStyles();assert.equal(styles.priority,'important');assert.equal(styles.ownedPriority,'important');assert.equal(styles.site,'visible');assert.equal(styles.pageSpoofCalled,false);assert.ok(styles.siteCursor&&styles.siteSpinner);
  if(mode!=='scope'){
   assert.equal(heldSignal.aborted,true);assert.equal(await manager.captureScreenshot('capture-tab'),undefined);assert.equal(calls,1);release();
  }
  manager.setProfileContext(context);
  // The native/provider receipt must settle before a replacement is admitted.
  let fresh;await wait(async()=>{fresh=await manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});return Boolean(fresh);});
  const png=Buffer.from(fresh,'base64');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const dimensions={width:png.readUInt32BE(16),height:png.readUInt32BE(20),bytes:png.length};assert.ok(dimensions&&dimensions.width===320&&dimensions.height===220&&dimensions.bytes<=1024*1024);
  fs.writeFileSync(path.join(out,mode+'-fresh.png'),Buffer.from(fresh,'base64'));
  report.lastNativeFrameBounds={mode,passed:true,viewport:surface.page,dimensions};
  assertPagePixels(fresh,mode);
  report.cases.push({mode,passed:true,lateFrameNotReturned:true,overlayRestored:true,siteDialogPreserved:true,replacementBlockedUntilReceipt:mode!=='scope',nativeFrames:calls,elapsedMs:Date.now()-started,dimensions});
 }
 let releaseDetach,detachHeld=false,detachCalls=0;
 manager.setScreenshotProvider(async()=>{const image=await view.webContents.capturePage(),data=image.resize({width:320,height:220}).toPNG().toString('base64');if(++detachCalls===1){detachHeld=true;return new Promise(resolve=>{releaseDetach=()=>resolve(data);});}return data;});
 const captureBeforeDetach=manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});await wait(()=>detachHeld);
 await manager.disconnect();const detached=await readStyles();
 report.detachedDocument={passed:false,ownVisibilityWithoutReattach:detached.owned};
 assert.equal(detached.owned,'visible','Disconnect must release retired presentation without waiting for a return');assert.equal(detached.ownedMarker,'visible');assert.equal(detached.ownedPriority,'important');assert.ok(detached.siteCursor&&detached.siteSpinner);assert.equal(detached.marker,'visible');
 releaseDetach();assert.equal(await captureBeforeDetach,undefined);assert.equal(manager.getClient(),undefined);
 assert.ok(await manager.attachToWebContents(view.webContents,'capture-tab'));const afterDetach=await manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});assert.ok(afterDetach);assertPagePixels(afterDetach,'after-detach');
 report.detachedDocument={...report.detachedDocument,passed:true,oldFrameNotReturned:true,pageIdsPreserved:true,reattachCaptureValid:true};
 let releaseRetarget,retargetHeld=false,retargetCalls=0;
 manager.setScreenshotProvider(async()=>{const image=await view.webContents.capturePage(),data=image.resize({width:320,height:220}).toPNG().toString('base64');if(++retargetCalls===1){retargetHeld=true;return new Promise(resolve=>{releaseRetarget=()=>resolve(data);});}return data;});
 const captureBeforeRetarget=manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});await wait(()=>retargetHeld);
 const other=new WebContentsView({webPreferences:{partition:context.partition,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});otherContents=other.webContents;registry.bindWebContents(otherContents,context);
 await otherContents.loadURL('data:text/html,'+encodeURIComponent('<!doctype html><title>Other public document</title><p id="oyvyo-virtual-cursor" style="visibility:visible!important">Other page cursor ID</p><p id="oyvyo-som-container-fixture">Other page marker ID</p>'));
 assert.ok(await manager.attachToWebContents(otherContents,'other-tab'));const inactiveOriginal=await readStyles();assert.equal(inactiveOriginal.owned,'visible','Retarget must restore the inactive original without return');assert.equal(inactiveOriginal.ownedMarker,'visible');report.retiredInactiveDocumentRestored=true;releaseRetarget();assert.equal(await captureBeforeRetarget,undefined);
 const otherPreserved=await otherContents.executeJavaScript("document.getElementById('oyvyo-virtual-cursor').style.visibility==='visible'&&!!document.getElementById('oyvyo-som-container-fixture')");assert.equal(otherPreserved,true);
 assert.ok(await manager.attachToWebContents(view.webContents,'capture-tab'));
 const returned=await readStyles();
 report.returnedDocument={passed:false,lateFrameNotReturned:true,otherPagePreserved:otherPreserved,returnedOwnVisibility:returned.owned};
 assert.equal(returned.owned,'visible','Returning to the original document must release retired capture presentation');assert.equal(returned.ownedMarker,'visible');assert.equal(returned.ownedPriority,'important');
 const returnedFrame=await manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});assert.ok(returnedFrame);assertPagePixels(returnedFrame,'returned-document');
 const returnedAfter=await readStyles();assert.equal(returnedAfter.owned,'visible');assert.equal(returnedAfter.ownedMarker,'visible');
 fs.writeFileSync(path.join(out,'returned-document.png'),Buffer.from(returnedFrame,'base64'));
 report.returnedDocument={...report.returnedDocument,passed:true,retiredPresentationRestored:true,freshFrameAccepted:true};
 await layer.setCursorLoading(false);await layer.unmarkElements();
 assert.equal(await manager.evaluateAgent(`(()=>{const p=${AGENT_PRESENTATION_SOURCE};return !p.get('spinner')&&!p.get('markers')})()`),true);
 await layer.scheduleCursorDismissal(0);await wait(async()=>!(await readStyles()).owned);
 const remaining=await readStyles();assert.ok(remaining.siteCursor&&remaining.siteSpinner);assert.equal(remaining.marker,'visible');assert.equal(remaining.pageSpoofCalled,false);
 const afterDynamic=await view.webContents.executeJavaScript('window.fixtureFrames');assert.ok(afterDynamic>beforeDynamic);
 report.pagePixelMatrix={passed:true,canvas:true,closedShadow:true,iframe:true,continuousAnimation:true,beforeDynamic,afterDynamic,pixelEvidence};
 let releaseNavigation,navigationHeld=false,navigationCalls=0;
 const beforeDocument=await manager.captureAgentDocument(manager.getClient());assert.ok(beforeDocument);
 manager.setScreenshotProvider(async()=>{const image=await view.webContents.capturePage(),data=image.resize({width:320,height:220}).toPNG().toString('base64');if(++navigationCalls===1){navigationHeld=true;return new Promise(resolve=>{releaseNavigation=()=>resolve(data);});}return data;});
 const oldCapture=manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});await wait(()=>navigationHeld);
 const loaded=new Promise(resolve=>view.webContents.once('did-finish-load',resolve));view.webContents.reload();await loaded;
 const afterDocument=await manager.captureAgentDocument(manager.getClient());assert.ok(afterDocument&&beforeDocument.loaderId!==afterDocument.loaderId);
 releaseNavigation();assert.equal(await oldCapture,undefined);
 const currentCapture=await manager.captureScreenshot('capture-tab',{maxWidth:320,maxHeight:220,maxBytes:1024*1024});assert.ok(currentCapture);
 fs.writeFileSync(path.join(out,'after-navigation.png'),Buffer.from(currentCapture,'base64'));
 report.navigationDuringCapture={passed:true,loaderChanged:true,lateFrameNotReturned:true,freshFrameAccepted:true};
 report.registeredPresentationOnly=true;report.pageIdsPreservedThroughCleanup=true;report.pageRegistrySpoofIgnored=true;
 report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 try{await manager?.disconnect();if(otherContents&&!otherContents.isDestroyed())otherContents.close();if(ownedContents&&!ownedContents.isDestroyed()){const closed=new Promise(resolve=>ownedContents.once('destroyed',resolve));ownedContents.close();await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,2000))]);}if(window&&!window.isDestroyed())window.destroy();}catch(error){report.cleanupError=String(error.message);process.exitCode=1;}
 report.closedNativeSurfaces=(!otherContents||otherContents.isDestroyed())&&(!ownedContents||ownedContents.isDestroyed())&&(!window||window.isDestroyed());try{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch(error){report.cleanupDirectoryError=error.code||error.name;process.exitCode=1;}fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length+Number(Boolean(report.navigationDuringCapture?.passed))+Number(Boolean(report.returnedDocument?.passed))+Number(Boolean(report.detachedDocument?.passed)),error:report.error,acceptance:report.acceptance}));app.exit(process.exitCode||0);
}})();
