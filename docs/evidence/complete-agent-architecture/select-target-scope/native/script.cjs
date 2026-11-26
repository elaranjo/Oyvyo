/* eslint-disable @typescript-eslint/no-var-requires */
const compiled=process.env.OYVYO_SELECT_COMPILED==='1';
if(!compiled)require('ts-node/register/transpile-only');
const path=require('node:path');
const load=name=>require(compiled?path.resolve(__dirname,'../../dist',name)+'.js':'../'+name);
const {app,BrowserWindow}=require('electron');
const {BrowserManager}=load('core/browser_manager');
const {HumanInteraction}=load('ai/human_interaction');
const {VisualPerceptionLayer}=load('ai/visual_perception');
const {ActionAgent}=load('agents/action_agent');
const {safeAgentFailure}=load('security/agent_failure');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const out=process.env.OYVYO_SELECT_REPORT_DIR;assert.ok(out);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const modules=['core/browser_manager','agents/action_agent','ai/human_interaction','ai/visual_perception','ai/actionability'];
const report={schemaVersion:1,createdAt:new Date().toISOString(),scriptSha256:sha(__filename),acceptance:'not-attested',nativeElectronCdp:true,realModelOrProvider:false,fullMainChatUi:false,compiledRuntime:compiled,typeScriptSourceViaTsNode:!compiled,
 sourceSha256:Object.fromEntries(modules.map(name=>['src/'+name+'.ts',sha('src/'+name+'.ts')])),compiledSha256:compiled?Object.fromEntries(modules.map(name=>['dist/'+name+'.js',sha('dist/'+name+'.js')])):{},cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-select-scope-'));app.setPath('userData',temp);
let win,manager;
(async()=>{try{
 await app.whenReady();win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});
 const controls='<select id="target" aria-label="Original select"><option value="one">One</option><option value="two">Two</option><optgroup disabled><option value="blocked">Blocked</option></optgroup></select><select id="decoy" aria-label="Decoy select"><option value="one">One</option><option value="two">Two</option></select>';
 let sequence=0;
 const fresh=async(kind='root')=>{
  const html=kind==='shadow'?`<div id="host"></div><script>document.getElementById('host').attachShadow({mode:'open'}).innerHTML=${JSON.stringify(controls)};</script>`:kind==='frame'?`<div style="height:130px"></div><iframe id="frame" style="margin-left:120px;width:400px;height:180px" srcdoc="${controls.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>`:controls;
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html>'+html+`<span>${sequence++}</span>`));
  if(!manager.getClient())assert.ok(await manager.attachToWebContents(win.webContents,'select-scope-fixture'));
  await manager.evaluate(`(()=>{const root=${kind==='shadow'?"document.getElementById('host').shadowRoot":kind==='frame'?"document.getElementById('frame').contentDocument":'document'};window.fixtureRoot=root;window.fixtureTarget=root.getElementById('target');window.fixtureDecoy=root.getElementById('decoy');window.selectChanges=0;window.fixtureTarget.addEventListener('change',()=>window.selectChanges++);return true})()`);
 };
 const human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:expression=>manager.evaluateAgent(expression)});
 const perception=new VisualPerceptionLayer(manager);const agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},humanInteraction:human,browserManager:manager,visualPerception:perception});
 const actualSelect=human.selectOption.bind(human);
 const observe=async()=>{const marks=await perception.markInteractiveElements({renderMarkers:false});const target=marks.find(mark=>mark.tagName.toUpperCase()==='SELECT'&&mark.ariaLabel==='Original select');assert.ok(target);return target;};
 for(const kind of ['root','shadow','frame']){
  report.stage='positive-'+kind;await fresh(kind);const target=await observe();
  await agent.execute({type:'selectOption',data:{id:target.id,value:'two'},targetObservation:target.observationId});
  const state=await manager.evaluate('({value:window.fixtureTarget.value,decoy:window.fixtureDecoy.value,changes:window.selectChanges})');
  assert.deepEqual(state,{value:'two',decoy:'one',changes:1});report.cases.push({scenario:'positive-'+kind,originalSelected:true,decoyUnchanged:true,exactlyOneChange:true});
 }
 for(const mutation of ['focus-on-click','late-focus','clone','cover','disabled','readonly','document','profile-roundtrip','scope-during-world','missing-option','disabled-option']){
  report.stage=mutation;await fresh();const target=await observe();
  if(mutation==='focus-on-click')await manager.evaluate("window.fixtureTarget.onfocus=()=>window.fixtureDecoy.focus();true");
  const client=manager.getClient(),originalRuntime=client.Runtime,originalPage=client.Page;let mutationEvaluations=0,injected=false;
  client.Runtime=new Proxy(originalRuntime,{get:(object,property)=>property==='evaluate'?async params=>{if(params.expression.includes('select.selectedIndex = option.index'))mutationEvaluations++;return object.evaluate(params);}:Reflect.get(object,property)});
  human.selectOption=async(value,second,options)=>{
   injected=true;
   if(mutation==='late-focus')await manager.evaluate('window.fixtureDecoy.focus();true');
   else if(mutation==='clone')await manager.evaluate("(()=>{const old=window.fixtureTarget;const clone=old.cloneNode(true);old.replaceWith(clone);window.fixtureTarget=clone;clone.focus();return true})()");
   else if(mutation==='cover')await manager.evaluate("(()=>{const r=window.fixtureTarget.getBoundingClientRect(),cover=document.createElement('div');cover.style.cssText='position:fixed;background:black;z-index:999999;left:'+r.x+'px;top:'+r.y+'px;width:'+r.width+'px;height:'+r.height+'px';document.body.append(cover);return true})()");
   else if(mutation==='disabled')await manager.evaluate('window.fixtureTarget.disabled=true;true');
   else if(mutation==='readonly')await manager.evaluate("window.fixtureTarget.setAttribute('aria-readonly','true');true");
   else if(mutation==='document')await fresh();
   else if(mutation==='profile-roundtrip'){const previous=manager.getProfileContext();manager.setProfileContext({id:'transient-select',partition:'private-select',status:'active',name:'Synthetic',isDefault:false});manager.setProfileContext(previous);}
   else if(mutation==='scope-during-world')client.Page=new Proxy(originalPage,{get:(object,property)=>property==='createIsolatedWorld'?async params=>{const result=await object.createIsolatedWorld(params);const previous=manager.getProfileContext();manager.setProfileContext({id:'world-select',partition:'private-world-select',status:'active',name:'Synthetic',isDefault:false});manager.setProfileContext(previous);return result;}:Reflect.get(object,property)});
   return actualSelect(value,second,options);
  };
  try{
   await assert.rejects(agent.execute({type:'selectOption',data:{id:target.id,value:mutation==='missing-option'?'missing':mutation==='disabled-option'?'blocked':'two'},targetObservation:target.observationId}),/No select element is focused/);
   assert.ok(injected);const state=await manager.evaluate('({value:window.fixtureTarget.value,decoy:window.fixtureDecoy.value,changes:window.selectChanges})');
   assert.deepEqual(state,{value:'one',decoy:'one',changes:0});
   const fenced=['document','profile-roundtrip','scope-during-world'].includes(mutation);assert.equal(mutationEvaluations,fenced?0:1);
   report.cases.push({scenario:mutation,lateMutationObserved:true,originalUnchanged:true,decoyUnchanged:true,noChangeEvent:true,mutationEvaluations,scopeFenced:fenced});
  }finally{human.selectOption=actualSelect;client.Runtime=originalRuntime;client.Page=originalPage;}
 }
 report.passed=true;
}catch(error){report.passed=false;report.failure=safeAgentFailure(error);process.exitCode=1;}
finally{await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,stage:report.stage,failure:report.failure,acceptance:'not-attested'}));app.exit(process.exitCode||0);}})();
