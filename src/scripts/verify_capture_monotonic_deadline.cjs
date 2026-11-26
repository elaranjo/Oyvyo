/* Actual Chromium capture plus an explicitly blocked host event loop. No
 * models, BrowserManager overlays, chat UI or native-driver-hang claim. */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const out=path.resolve(process.env.OYVYO_CAPTURE_REPORT_DIR||'');
assert.ok(process.env.OYVYO_CAPTURE_REPORT_DIR);fs.mkdirSync(out,{recursive:true});
assert.ok(!fs.existsSync(path.join(out,'results.json')));
const gatePath=path.resolve(process.env.OYVYO_CAPTURE_GATE_PATH||'dist/core/bounded_capture.js');
const {BoundedCapture}=require(gatePath),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-monotonic-capture-'));
app.setPath('userData',root);app.on('window-all-closed',()=>{});
for(const flag of ['disable-backgrounding-occluded-windows','disable-renderer-backgrounding'])app.commandLine.appendSwitch(flag);
const report={schemaVersion:1,passed:false,actualChromiumCapture:false,eventLoopDelayFixture:true,nativeDriverHang:false,models:false,chatUi:false,acceptance:'not-attested',frozenSha256:Object.fromEntries([__filename,gatePath,process.execPath,'src/core/bounded_capture.ts'].map(p=>[path.relative(process.cwd(),p),sha(p)]))};
let window;
(async()=>{try{
 await app.whenReady();
 window=new BrowserWindow({show:true,width:320,height:240,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 await window.loadURL('data:text/html,<title>Public capture timing fixture</title><p>Public native frame</p>');
 window.show();window.focus();app.focus({steal:true});window.webContents.focus();
 // Warm the compositor before the bounded read; no inference or downloaded data.
 let warm=false;const readyUntil=performance.now()+5000;
 while(!warm&&performance.now()<readyUntil){
  try{warm=!(await window.webContents.capturePage()).isEmpty();}catch{/* compositor not ready */}
  if(!warm)await new Promise(resolve=>setTimeout(resolve,25));
 }
 assert.ok(warm,'Compositor readiness before the bounded measurement');
 const gate=new BoundedCapture();let signal,timerObserved=false,timer;
 const image=await gate.run(async lease=>{
  signal=lease.signal;
  const native=await window.webContents.capturePage();assert.ok(!native.isEmpty());
  report.actualChromiumCapture=true;
  const bytes=native.toPNG();report.nativePngBytes=bytes.length;
  assert.equal(signal.aborted,false,'Native receipt arrived before the timer');
  timer=setTimeout(()=>{timerObserved=true;},0);
  const until=performance.now()+350;while(performance.now()<until){/* controlled host stall */}
  report.timerObservedBeforeReturn=timerObserved;
  return bytes.toString('base64');
 },undefined,300);
 await gate.whenIdle();clearTimeout(timer);
 report.expiredFrameRejected=image===undefined;
 report.signalRetired=signal?.aborted===true;
 report.pendingAfterSettlement=gate.isPending;
 assert.equal(report.timerObservedBeforeReturn,false);
 assert.equal(report.expiredFrameRejected,true,'Expired native frame must not publish before delayed timer callback');
 assert.equal(report.signalRetired,true);assert.equal(gate.isPending,false);
 const fresh=await gate.run(async()=>{
  const native=await window.webContents.capturePage();return native.toPNG().toString('base64');
 },undefined,3000);
 assert.ok(fresh);report.freshFrameAccepted=true;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 if(window&&!window.isDestroyed())window.destroy();
 report.closedNativeSurfaces=!window||window.isDestroyed();fs.rmSync(root,{recursive:true,force:true});
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,expiredFrameRejected:report.expiredFrameRejected,actualChromiumCapture:report.actualChromiumCapture,closedNativeSurfaces:report.closedNativeSurfaces}));app.exit(process.exitCode||0);
}})();
