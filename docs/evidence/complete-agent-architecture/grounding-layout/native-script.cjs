const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager'),{ActionAgent}=require('../../dist/agents/action_agent'),{HumanInteraction}=require('../../dist/ai/human_interaction');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const out=process.env.OYVYO_POINTER_REPORT_DIR;assert.ok(out);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const modules=['core/browser_manager','core/agent_pointer_target','core/agent_node_graph','core/exact_pointer_hit','core/debugger_adapter','ai/human_interaction','ai/input_session','agents/action_agent'];
const report={schemaVersion:1,createdAt:new Date().toISOString(),scriptSha256:sha(__filename),nativeElectronCdp:true,models:false,fullMainChatUi:false,acceptance:'not-attested',sourceSha256:Object.fromEntries(modules.map(n=>['src/'+n+'.ts',sha('src/'+n+'.ts')])),compiledSha256:Object.fromEntries(modules.map(n=>['dist/'+n+'.js',sha('dist/'+n+'.js')])),cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-pointer-hit-'));app.setPath('userData',temp);let win,manager;
(async()=>{try{await app.whenReady();win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});
const human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:e=>manager.evaluateAgent(e)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},humanInteraction:human,browserManager:manager});
for(const scenario of ['root','canvas','shadow','frame','fractional','fractional-shadow','fractional-frame','clone','overlay','move','fractional-clone','grounding-current','grounding-stale','grounding-late','node-current','node-clone','node-clone-shadow','node-clone-frame','node-reparent','node-admission','node-retired-inflight','receiver-disabled','receiver-aria','receiver-transparent','receiver-disabled-child','receiver-aria-shadow','receiver-aria-frame','receiver-readonly','receiver-legend','receiver-late-disabled','receiver-late-aria','receiver-late-transparent','receiver-late-inert','receiver-late-hidden','receiver-forged-style','receiver-forged-style-frame','node-layout','node-layout-shadow','node-layout-frame','node-layout-container-frame','node-layout-admission']){
 const fractional=scenario.startsWith('fractional');
 const controls='<button id="target" style="position:absolute;left:20px;top:20px;width:100px;height:50px">Public</button>';
 const content=scenario.startsWith('node-layout')?controls+'<button id="decoy" style="position:absolute;left:180px;top:20px;width:100px;height:50px">Other</button>':fractional?'<button id="decoy" style="position:absolute;left:20px;top:20px;width:20.5px;height:50px;border:0;padding:0"></button><button id="target" style="position:absolute;left:40.5px;top:20px;width:60px;height:50px;border:0;padding:0"></button>':controls;
 let html=content;
 if(scenario==='receiver-disabled-child')html='<button disabled style="position:absolute;left:20px;top:20px;width:100px;height:50px;padding:0"><span id="target" style="display:block;width:100%;height:100%">Public</span></button>';
 if(scenario==='receiver-readonly')html='<input id="target" readonly value="public" style="position:absolute;left:20px;top:20px;width:100px;height:50px">';
 if(scenario==='receiver-legend')html='<fieldset disabled><legend><input id="target" value="public" style="position:absolute;left:20px;top:20px;width:100px;height:50px"></legend></fieldset>';
 if(scenario==='canvas')html='<canvas id="target" width="100" height="50" style="position:absolute;left:20px;top:20px"></canvas>';
 if(scenario.endsWith('shadow'))html=`<div id="host"></div><script>host.attachShadow({mode:'open'}).innerHTML=${JSON.stringify(content)};</script>`;
 if(scenario.endsWith('frame'))html=`<iframe id="child" style="position:absolute;left:100px;top:100px;border:0;width:300px;height:200px" srcdoc="${content.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>`;
 await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html>'+html));if(!manager.getClient())assert.ok(await manager.attachToWebContents(win.webContents,'pointer-fixture'));
 const setup=await win.webContents.executeJavaScript(`(()=>{const root=${scenario.endsWith('shadow')?"document.getElementById('host').shadowRoot":scenario.endsWith('frame')?"document.getElementById('child').contentDocument":'document'};const target=root.getElementById('target');window.fixtureEvents=[];window.clickTargets=[];window.fixtureTarget=target;root.addEventListener('mousedown',()=>fixtureEvents.push('press'));root.addEventListener('click',e=>{fixtureEvents.push('click');clickTargets.push(e.target.id)});${scenario.endsWith('clone')?"target.addEventListener('mouseover',()=>target.replaceWith(target.cloneNode(true)),{once:true});":scenario==='overlay'?"target.addEventListener('mouseover',()=>{const el=document.createElement('div');el.style='position:absolute;left:20px;top:20px;width:100px;height:50px;background:red';document.body.append(el);},{once:true});":scenario==='move'?"target.addEventListener('mouseover',()=>target.style.left='30px',{once:true});":''}return true})()`);assert.ok(setup);
 if(scenario.startsWith('receiver-'))await manager.evaluate(`(()=>{
   const target=window.fixtureTarget;
   if(${JSON.stringify(scenario)}==='receiver-disabled')target.disabled=true;
   if(${JSON.stringify(scenario)}==='receiver-aria')target.setAttribute('aria-disabled','true');
   if(${JSON.stringify(scenario)}==='receiver-transparent')target.style.opacity='0';
   if(${JSON.stringify(scenario)}.startsWith('receiver-forged-style')){
     target.style.opacity='0';target.ownerDocument.defaultView.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1',transform:'none'});
   }
   if(${JSON.stringify(scenario)}==='receiver-aria-shadow')target.getRootNode().host.setAttribute('aria-disabled','true');
   if(${JSON.stringify(scenario)}==='receiver-aria-frame')target.ownerDocument.defaultView.frameElement.setAttribute('aria-disabled','true');
   if(${JSON.stringify(scenario)}.startsWith('receiver-late-'))target.addEventListener('mouseover',()=>{
     if(${JSON.stringify(scenario)}==='receiver-late-disabled')target.disabled=true;
     if(${JSON.stringify(scenario)}==='receiver-late-aria')target.setAttribute('aria-disabled','true');
     if(${JSON.stringify(scenario)}==='receiver-late-transparent')target.style.opacity='0';
     if(${JSON.stringify(scenario)}==='receiver-late-inert')target.setAttribute('inert','');
     if(${JSON.stringify(scenario)}==='receiver-late-hidden')target.style.visibility='hidden';
   },{once:true});return true;
 })()`);
 const point=scenario.endsWith('frame')?{x:fractional?140.75:140,y:140}:{x:fractional?40.75:40,y:40};let presses=0;const client=manager.getClient(),actual=client.Input.dispatchMouseEvent;
 // Adapter domain proxies resolve methods dynamically, so native receipts are
 // counted at the debugger boundary rather than replacing a domain property.
 const actualSend=win.webContents.debugger.sendCommand.bind(win.webContents.debugger);
 win.webContents.debugger.sendCommand=async(method,params)=>{if(method==='Input.dispatchMouseEvent'&&params.type==='mousePressed')presses++;return actualSend(method,params);};
 try{
  const originalMove=human.moveMouse.bind(human),sourceRevision=manager.getAgentScopeRevision();
  const originalPointer=manager.captureAgentPointer.bind(manager);
  if(scenario==='node-reparent')await manager.evaluate("window.fixtureParent=document.createElement('div');document.body.append(window.fixtureParent);true");
  const nodeGraph=scenario.startsWith('node-')?await manager.captureAgentNodeGraph():undefined;
  if(scenario.startsWith('node-'))assert.ok(nodeGraph);
  if(scenario==='node-retired-inflight'){
    const originalRead=manager.evaluateInAgentDocument.bind(manager);
    manager.evaluateInAgentDocument=async(...args)=>{const value=await originalRead(...args);manager.releaseAgentNodeGraph(nodeGraph);return value;};
    try{assert.equal(await manager.isAgentNodeGraphCurrent(nodeGraph),false,'A retired lease cannot return a late matching proof');}finally{manager.evaluateInAgentDocument=originalRead;}
  }
  const clone=()=>manager.evaluate("(()=>{window[Symbol.for('oyvyo.agent.node-graph.v1')]={ids:new WeakMap(),next:1};const old=window.fixtureTarget;const replacement=old.cloneNode(true);old.replaceWith(replacement);window.fixtureTarget=replacement;return true})()");
  if(scenario.startsWith('node-clone'))await clone();
  const shiftLayout=()=>manager.evaluate("(()=>{const target=window.fixtureTarget;target.style.left='180px';target.getRootNode().getElementById('decoy').style.left='20px';return true})()");
  if(['node-layout','node-layout-shadow','node-layout-frame'].includes(scenario))await shiftLayout();
  if(scenario==='node-layout-container-frame')await manager.evaluate("document.getElementById('child').style.left='110px';true");
  if(scenario==='node-layout-admission')manager.captureAgentPointer=async(...args)=>{const result=await originalPointer(...args);await shiftLayout();return result;};
  if(scenario==='node-reparent')await manager.evaluate('window.fixtureParent.appendChild(window.fixtureTarget);true');
  if(scenario==='node-admission')manager.captureAgentPointer=async(...args)=>{const result=await originalPointer(...args);await clone();return result;};
  const roundtrip=()=>{const original=manager.getProfileContext();manager.setProfileContext({id:'grounding-detour',partition:'grounding-fixture',status:'active',name:'Fixture',isDefault:false});manager.setProfileContext(original);};
  if(scenario==='grounding-stale')roundtrip();
  if(scenario==='grounding-late')human.moveMouse=async(...args)=>{await originalMove(...args);roundtrip();};
  const command=()=>agent.execute({type:'click',data:point,...((scenario.startsWith('grounding-')||nodeGraph)?{groundingScopeRevision:sourceRevision}:{}),...(nodeGraph?{groundingNodeGraph:nodeGraph}:{})});
  if(scenario.startsWith('receiver-')&&!['receiver-readonly','receiver-legend'].includes(scenario)){await assert.rejects(command,/Pointer hit target (unavailable|changed)/);assert.equal(presses,0);assert.deepEqual(await win.webContents.executeJavaScript('fixtureEvents'),[]);}
  else if(['node-clone','node-clone-shadow','node-clone-frame','node-reparent','node-admission','node-retired-inflight','node-layout','node-layout-shadow','node-layout-frame','node-layout-container-frame','node-layout-admission'].includes(scenario)){try{await assert.rejects(command,/Grounding node identities changed/);assert.equal(presses,0);assert.deepEqual(await win.webContents.executeJavaScript('fixtureEvents'),[]);}finally{manager.captureAgentPointer=originalPointer;}}
  else if(['grounding-stale','grounding-late'].includes(scenario)){try{await assert.rejects(command,/Grounding scope lineage expired/);assert.equal(presses,0);assert.deepEqual(await win.webContents.executeJavaScript('fixtureEvents'),[]);}finally{human.moveMouse=originalMove;}}
  else if(['clone','overlay','move','fractional-clone'].includes(scenario)){await assert.rejects(command,/Pointer hit target changed/);assert.equal(presses,0);assert.deepEqual(await win.webContents.executeJavaScript('fixtureEvents'),[]);}
  else {await command();assert.equal(presses,1);assert.equal((await win.webContents.executeJavaScript('fixtureEvents')).filter(e=>e==='click').length,1);assert.deepEqual(await win.webContents.executeJavaScript('clickTargets'),['target']);}
  if(nodeGraph){manager.releaseAgentNodeGraph(nodeGraph);assert.equal(await manager.isAgentNodeGraphCurrent(nodeGraph),false);}
  report.cases.push({scenario,passed:true,presses,substitutedTargetClicked:false});
 }finally{win.webContents.debugger.sendCommand=actualSend;void actual;}
}
report.passed=true;
}catch(error){report.passed=false;report.failure=String(error.message);process.exitCode=1;}finally{await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failure:report.failure,acceptance:'not-attested'}));app.exit(process.exitCode||0);}})();
