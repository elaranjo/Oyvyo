// Component probe: real Electron native input, owner shell, page views, registry
// and production action fence. Input/focus are fixtures, not manual OS proof.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const out=path.resolve(process.env.OYVYO_WINDOW_INPUT_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,'src/main/tabs.ts','dist/main/tabs.js','src/core/agent_input_fence.ts','dist/core/agent_input_fence.js','src/core/agent_pointer_input.ts','dist/core/agent_pointer_input.js'];
for(const p of ['src/main/window_input_activity.ts','dist/main/window_input_activity.js'])if(fs.existsSync(p))files.push(p);
const frozen=Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)]));
const report={passed:false,acceptance:'not-attested',actualElectronCollector:true,actualAgentFence:true,inputAndFocusFixtures:true,actualBrowserTaskOrModels:false,manualOsUser:false,frozenSha256:frozen,cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-window-input-'));report.temporaryRoot=root;app.setPath('userData',root);app.on('window-all-closed',()=>{});
// Never let Electron turn a fixture cleanup exception into an unattended modal.
process.on('uncaughtException',error=>{report.passed=false;report.uncaughtException=String(error.stack||error);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.error(report.uncaughtException);app.exit(1);});
report.fixtureHiddenRendererFlags=['disable-backgrounding-occluded-windows','disable-renderer-backgrounding','disable-background-timer-throttling'].map(flag=>{assert(app.commandLine.hasSwitch(flag));return '--'+flag;});
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');
const {isAgentInputFenceCurrent}=require('../../dist/core/agent_input_fence'),{beginAgentPointerInput}=require('../../dist/core/agent_pointer_input');
const pause=ms=>new Promise(r=>setTimeout(r,ms));const owners=[];
async function input(contents,event){let seen=false;const type=event.type.startsWith('key')?'before-input-event':'before-mouse-event';const observer=(_e,v)=>{if(v.type===event.type)seen=true;};contents.on(type,observer);contents.focus();contents.sendInputEvent(event);const end=performance.now()+1500;while(!seen&&performance.now()<end)await pause(5);contents.removeListener(type,observer);assert(seen,'Native event must reach the selected real surface');await pause(20);}
function add(name,passed,details={}){report.cases.push({name,passed,...details});}
(async()=>{try{
 await app.whenReady();
 for(let i=0;i<2;i++){
  const profile={id:'window-input-'+i,partition:i?'private:window-input-isolation':'persist:window-input-normal',status:'active'};
  const owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});owners.push(owner);
  await owner.loadURL('data:text/html,<title>Public shell</title><input autofocus aria-label="Public shell input">');registry.bindWindow(owner,profile);assert(registry.activateWindow(owner,profile));
 }
 tabs.registerTabsRuntime({getMainWindow:()=>owners[0],getWindowById:id=>owners.find(w=>`window-${w.id}`===id)??null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>false});
 for(let i=0;i<2;i++){
  const windowId=`window-${owners[i].id}`,profile=registry.getContextForWindow(owners[i]);assert(tabs.setCanvasBounds({x:0,y:124,width:800,height:444},windowId));
  for(let j=0;j<(i?1:2);j++){const id=`input-${i}-${j}`;assert(tabs.createTab('data:text/html,<title>Public page</title><input autofocus aria-label="Public page input">',profile,{id,targetWindowId:windowId,activation:'foreground'}));const c=tabs.getBrowserTabs().get(id).view.webContents;if(c.isLoading())await new Promise(r=>c.once('did-stop-loading',r));}
 }
 const id='input-0-1',other='input-1-0',s=()=>tabs.getTabInteractionSnapshot(id),o=()=>tabs.getTabInteractionSnapshot(other),page=tabs.getBrowserTabs().get(id).view.webContents,shell=owners[0].webContents;
 tabs.switchToTab(id);await pause(50);const before=s(),otherBefore=o(),end=tabs.beginAgentTabAction(id);
 await input(shell,{type:'keyDown',keyCode:'H'});await pause(850);
 const held=s(),otherHeld=o();add('shell-key-revokes-and-holds',held.sequence===before.sequence+1&&held.isInteracting===true&&!isAgentInputFenceCurrent(page),{sequenceDelta:held.sequence-before.sequence,held:held.isInteracting===true,fenceCurrent:isAgentInputFenceCurrent(page)});
 add('private-window-isolation',otherHeld.sequence===otherBefore.sequence&&otherHeld.isInteracting!==true);
 add('one-owner-listener-for-two-tabs',shell.listenerCount('before-input-event')===1&&tabs.getTabInteractionSnapshot('input-0-0').sequence>0,{ownerKeyboardListeners:shell.listenerCount('before-input-event')});
 await input(shell,{type:'keyUp',keyCode:'H'});const released=s();add('shell-release-starts-quiet',released.isInteracting!==true&&released.idleForMs<100,{idleForMs:released.idleForMs??null});end();
 await input(page,{type:'keyDown',keyCode:'J'});await input(shell,{type:'keyDown',keyCode:'K'});await input(shell,{type:'keyUp',keyCode:'K'});await pause(850);
 const cross=s();await input(shell,{type:'keyUp',keyCode:'J'});const afterCross=s();add('page-down-shell-up',cross.isInteracting===true&&afterCross.isInteracting!==true&&afterCross.idleForMs<100,{heldAcrossSurface:cross.isInteracting===true,released:afterCross.isInteracting!==true});
 await input(shell,{type:'keyDown',keyCode:'L'});await input(page,{type:'keyUp',keyCode:'L'});add('shell-down-page-up',s().isInteracting!==true&&s().idleForMs<100);
 const pointerBefore=s();const pointerEnd=tabs.beginAgentTabAction(id);await input(shell,{type:'mouseDown',x:10,y:10,button:'left',clickCount:1});await pause(850);const pointerHeld=s();await input(shell,{type:'mouseUp',x:10,y:10,button:'left',clickCount:1});
 add('shell-pointer-revokes-and-releases',pointerHeld.sequence>pointerBefore.sequence&&pointerHeld.isInteracting===true&&!isAgentInputFenceCurrent(page)&&s().isInteracting!==true&&s().idleForMs<100);pointerEnd();
 // A tagged real CDP page dispatch must not become owner-shell human input.
 await pause(850);const ownBefore=s();page.debugger.attach('1.3');const done=beginAgentPointerInput(page,'Input.dispatchMouseEvent',{type:'mousePressed',x:20,y:20,button:'left'});
 try{await page.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',x:20,y:20,button:'left',clickCount:1});await pause(50);}finally{done();}
 const ownAfter=s();await page.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',x:20,y:20,button:'left',clickCount:1});page.debugger.detach();add('own-page-pointer-not-shell-intervention',ownAfter.sequence===ownBefore.sequence&&ownAfter.isInteracting!==true,{sequenceDelta:ownAfter.sequence-ownBefore.sequence});
 report.passed=report.cases.every(c=>c.passed);
}catch(error){report.error=String(error.stack||error);}finally{
 for(const owner of owners)if(!owner.isDestroyed())owner.destroy();fs.rmSync(root,{recursive:true,force:true});report.temporaryDataRemoved=!fs.existsSync(root);report.frozenInputsUnchanged=Object.entries(frozen).every(([p,h])=>sha(p)===h);
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases,error:report.error}));app.exit(report.passed?0:1);
}})();
