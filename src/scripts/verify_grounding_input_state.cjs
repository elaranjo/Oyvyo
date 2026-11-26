const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager');
const {ActionAgent}=require('../../dist/agents/action_agent');
const {HumanInteraction}=require('../../dist/ai/human_interaction');
const out=path.resolve(process.env.OYVYO_GROUNDING_STATE_DIR||'');assert(process.env.OYVYO_GROUNDING_STATE_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const modules=['core/agent_node_graph','core/browser_manager','core/agent_world','core/exact_pointer_hit','core/agent_pointer_target','agents/action_agent','ai/human_interaction'];
const report={schemaVersion:1,passed:false,actualChromiumInput:true,actualManagerGraphAgent:true,models:false,chatUi:false,acceptance:'not-attested',cases:[],frozenSha256:Object.fromEntries([__filename,...modules.flatMap(m=>['src/'+m+'.ts','dist/'+m+'.js'])].map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-grounding-input-state-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
let win,manager;
(async()=>{try{
 await app.whenReady();win=new BrowserWindow({show:true,width:640,height:440,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
 manager=new BrowserManager({maxConnectAttempts:1});
 const human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:e=>manager.evaluateAgent(e)});
 const agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},browserManager:manager,humanInteraction:human});
 const scenarios=['unchanged','readonly-current','hidden','pointer-none','transparent','disabled','aria','inert','stacking','hidden-shadow','hidden-frame','cssom-hidden','forged-style-hidden','clip','clip-shadow','clip-frame','cssom-clip','forged-style-clip'];
 for(const scenario of scenarios){
  const controls='<style>button,input{position:absolute;left:20px;top:20px;width:100px;height:50px}#target{z-index:2}#decoy{z-index:1}</style><button id="decoy">Other</button>'+(scenario==='readonly-current'?'<input id="target" readonly>':'<button id="target">Public</button>');
  let body=controls;
  if(scenario.endsWith('shadow'))body='<div id="host"></div><script>host.attachShadow({mode:"open"}).innerHTML='+JSON.stringify(controls)+'</script>';
  if(scenario.endsWith('frame'))body='<iframe id="frame" style="position:absolute;left:100px;top:100px;width:300px;height:200px;border:0" srcdoc="'+controls.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"></iframe>';
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html>'+body));
  if(!manager.getClient())assert(await manager.attachToWebContents(win.webContents,'grounding-state-fixture'));
  await win.webContents.executeJavaScript(`(()=>{const root=${scenario.endsWith('shadow')?'host.shadowRoot':scenario.endsWith('frame')?'frame.contentDocument':'document'};window.fixtureTarget=root.getElementById('target');window.clicks=[];root.addEventListener('click',e=>clicks.push(e.target.id));return true})()`);
  const graph=await manager.captureAgentNodeGraph();assert(graph);const revision=manager.getAgentScopeRevision();
  const before=await manager.evaluate('(()=>{const r=fixtureTarget.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()');
  await manager.evaluate(`(()=>{const t=window.fixtureTarget;switch(${JSON.stringify(scenario)}){
   case 'hidden':case 'hidden-shadow':case 'hidden-frame':t.style.visibility='hidden';break;
   case 'pointer-none':t.style.pointerEvents='none';break;
   case 'transparent':t.style.opacity='0';break;
   case 'disabled':t.disabled=true;break;
   case 'aria':t.setAttribute('aria-disabled','true');break;
   case 'inert':t.setAttribute('inert','');break;
   case 'stacking':t.style.zIndex='0';break;
   case 'cssom-hidden':t.ownerDocument.styleSheets[0].insertRule('#target {visibility:hidden}',t.ownerDocument.styleSheets[0].cssRules.length);break;
   case 'forged-style-hidden':t.style.visibility='hidden';window.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1',pointerEvents:'auto',zIndex:'2'});break;
   case 'clip':case 'clip-shadow':case 'clip-frame':t.style.clipPath='inset(100%)';break;
   case 'cssom-clip':t.ownerDocument.styleSheets[0].insertRule('#target {clip-path:inset(100%)}',t.ownerDocument.styleSheets[0].cssRules.length);break;
   case 'forged-style-clip':t.style.clipPath='inset(100%)';window.getComputedStyle=()=>({display:'block',visibility:'visible',opacity:'1',pointerEvents:'auto',zIndex:'2',clipPath:'none'});break;
  }return true})()`);
  const after=await manager.evaluate('(()=>{const r=fixtureTarget.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()');assert.deepEqual(after,before);
  const current=await manager.isAgentNodeGraphCurrent(graph),positive=['unchanged','readonly-current'].includes(scenario);
  let presses=0,error;const send=win.webContents.debugger.sendCommand.bind(win.webContents.debugger);
  win.webContents.debugger.sendCommand=async(method,args)=>{if(method==='Input.dispatchMouseEvent'&&args.type==='mousePressed')presses++;return send(method,args);};
  try{await agent.execute({type:'click',data:scenario.endsWith('frame')?{x:140,y:140}:{x:40,y:40},groundingScopeRevision:revision,groundingNodeGraph:graph});}catch(e){error=e.message;}finally{win.webContents.debugger.sendCommand=send;manager.releaseAgentNodeGraph(graph);}
  const clicks=await win.webContents.executeJavaScript('clicks');
  const passed=positive?current&&presses===1&&clicks.length===1&&clicks[0]==='target':!current&&presses===0&&clicks.length===0&&/Grounding node identities changed/.test(error||'');
  report.cases.push({scenario,passed,graphCurrent:current,geometryUnchanged:true,presses,clicks,error});
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();report.closedNativeSurfaces=!win||win.isDestroyed();
 try{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failed:report.cases.filter(c=>!c.passed).map(c=>c.scenario)}));app.exit(process.exitCode||0);
}})();
