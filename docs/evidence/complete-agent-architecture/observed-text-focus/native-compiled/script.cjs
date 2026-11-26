/* eslint-disable @typescript-eslint/no-var-requires */
const compiled=process.env.OYVYO_TEXT_COMPILED==='1';if(!compiled)require('ts-node/register/transpile-only');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const load=name=>require(compiled?path.resolve(__dirname,'../../dist',name)+'.js':'../'+name);
const {app,BrowserWindow}=require('electron');const {BrowserManager}=load('core/browser_manager'),{HumanInteraction}=load('ai/human_interaction'),{VisualPerceptionLayer}=load('ai/visual_perception'),{ActionAgent}=load('agents/action_agent'),{safeAgentFailure}=load('security/agent_failure');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');const out=process.env.OYVYO_TEXT_REPORT_DIR;assert.ok(out);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const modules=['core/browser_manager','agents/action_agent','ai/human_interaction','ai/visual_perception','ai/actionability'];
const report={schemaVersion:1,createdAt:new Date().toISOString(),scriptSha256:sha(__filename),acceptance:'not-attested',nativeElectronCdp:true,realModelOrProvider:false,fullMainChatUi:false,compiledRuntime:compiled,typeScriptSourceViaTsNode:!compiled,sourceSha256:Object.fromEntries(modules.map(name=>['src/'+name+'.ts',sha('src/'+name+'.ts')])),compiledSha256:compiled?Object.fromEntries(modules.map(name=>['dist/'+name+'.js',sha('dist/'+name+'.js')])):{},cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-observed-text-'));app.setPath('userData',temp);let win,manager;
(async()=>{try{
 await app.whenReady();win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});let sequence=0;
 const fresh=async(kind,type)=>{
  const old=type==='replaceText'?'Old':'';
  const controls=(rich=false)=>rich?`<div id="target" contenteditable="true" role="textbox" aria-label="Original text" style="display:inline-block;width:180px;height:30px;border:1px solid">${old}</div><input id="decoy" value="Untouched">`:`${kind==='frame'?'<textarea id="target" aria-label="Original text">'+old+'</textarea>':'<input id="target" aria-label="Original text" value="'+old+'">'}<input id="decoy" aria-label="Decoy" value="Untouched">`;
  const inner=controls(kind==='rich'),html=kind==='shadow'?`<div id="host"></div><script>document.getElementById('host').attachShadow({mode:'open'}).innerHTML=${JSON.stringify(inner)};</script>`:kind==='frame'?`<div style="height:100px"></div><iframe id="frame" style="margin-left:100px;width:500px;height:150px" srcdoc="${inner.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>`:inner;
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html>'+html+`<span>${sequence++}</span>`));if(!manager.getClient())assert.ok(await manager.attachToWebContents(win.webContents,'observed-text-fixture'));
  await manager.evaluate(`(()=>{const root=${kind==='shadow'?"document.getElementById('host').shadowRoot":kind==='frame'?"document.getElementById('frame').contentDocument":'document'};window.fixtureRoot=root;window.fixtureTarget=root.getElementById('target');window.originalTarget=window.fixtureTarget;window.fixtureDecoy=root.getElementById('decoy');window.targetInputs=0;window.decoyInputs=0;window.enterKeys=0;window.fixtureTarget.addEventListener('input',()=>window.targetInputs++);window.fixtureDecoy.addEventListener('input',()=>window.decoyInputs++);root.addEventListener('keydown',event=>{if(event.key==='Enter')window.enterKeys++;});window.fixtureDecoy.focus();return true})()`);
 };
 const perception=new VisualPerceptionLayer(manager),human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:expression=>manager.evaluateAgent(expression)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},humanInteraction:human,browserManager:manager,visualPerception:perception});
 const actualType=human.typeText.bind(human),actualReplace=human.replaceText.bind(human),actualEvaluate=manager.evaluateInAgentDocument.bind(manager);
 const observe=async()=>{const marks=await perception.markInteractiveElements({renderMarkers:false});const mark=marks.find(item=>item.ariaLabel==='Original text');assert.ok(mark);return mark;};
 const state=()=>manager.evaluate("({text:('value' in window.fixtureTarget)?window.fixtureTarget.value:window.fixtureTarget.textContent,oldText:('value' in window.originalTarget)?window.originalTarget.value:window.originalTarget.textContent,decoy:window.fixtureDecoy.value,targetInputs:window.targetInputs,decoyInputs:window.decoyInputs,enterKeys:window.enterKeys})");
 for(const kind of ['root','shadow','frame','rich'])for(const type of ['type','replaceText']){
  report.stage='positive-'+kind+'-'+type;await fresh(kind,type);const mark=await observe();await agent.execute({type,data:{id:mark.id,text:'New',x:700,y:500},targetObservation:mark.observationId});const result=await state();assert.equal(result.text,'New');assert.equal(result.decoy,'Untouched');assert.equal(result.decoyInputs,0);assert.ok(result.targetInputs>0);
  report.cases.push({scenario:'positive-'+kind,type,originalReceivedText:true,decoyUnchanged:true,idPreferredOverCoordinates:true});
 }
 for(const type of ['type','replaceText'])for(const mutation of ['focus-on-click','late-focus','clone','readonly','cover','document','profile-roundtrip','before-submit']){
  report.stage=mutation+'-'+type;await fresh('root',type);const mark=await observe();let injected=false;
  if(mutation==='focus-on-click')await manager.evaluate('window.fixtureTarget.onfocus=()=>window.fixtureDecoy.focus();true');
  if(mutation==='before-submit')await manager.evaluate("window.fixtureTarget.addEventListener('input',()=>{if(window.fixtureTarget.value==='New')window.fixtureDecoy.focus();});true");
  const inject=async()=>{injected=true;if(mutation==='late-focus')await manager.evaluate('window.fixtureDecoy.focus();true');else if(mutation==='clone')await manager.evaluate("(()=>{const old=window.fixtureTarget,clone=old.cloneNode(true);old.replaceWith(clone);window.fixtureTarget=clone;clone.focus();return true})()");else if(mutation==='readonly')await manager.evaluate('window.fixtureTarget.readOnly=true;true');else if(mutation==='cover')await manager.evaluate("(()=>{const r=window.fixtureTarget.getBoundingClientRect(),cover=document.createElement('div');cover.style.cssText='position:fixed;background:black;z-index:999999;left:'+r.x+'px;top:'+r.y+'px;width:'+r.width+'px;height:'+r.height+'px';document.body.append(cover);return true})()");else if(mutation==='document')await fresh('root',type);else if(mutation==='profile-roundtrip'){const previous=manager.getProfileContext();manager.setProfileContext({id:'transient-text',partition:'private-text',status:'active',name:'Synthetic',isDefault:false});manager.setProfileContext(previous);}};
  human.typeText=async(text,options)=>{await inject();return actualType(text,options);};human.replaceText=async(text,options)=>{await inject();return actualReplace(text,options);};
  try{
   await assert.rejects(agent.execute({type,data:{id:mark.id,text:'New',submit:mutation==='before-submit'},targetObservation:mark.observationId}),/Observed text target lost focus or document/);
   if(mutation!=='focus-on-click')assert.ok(injected);const result=await state();assert.equal(result.decoy,'Untouched');assert.equal(result.decoyInputs,0);assert.equal(result.enterKeys,0);
   const partial=mutation==='before-submit';assert.equal(result.text,partial?'New':type==='replaceText'?'Old':'');if(!partial)assert.equal(result.targetInputs,0);
   report.cases.push({scenario:mutation,type,lateGuardRejected:true,decoyUnchanged:true,noEnter:true,originalUnchanged:!partial,partialOwnInput:partial});
  }finally{human.typeText=actualType;human.replaceText=actualReplace;}
 }
 for(const mutation of ['selection-race','after-delete']){
  report.stage=mutation;await fresh('root','replaceText');const mark=await observe();let injected=false;
  if(mutation==='selection-race')manager.evaluateInAgentDocument=async(client,document,expression)=>{if(expression.includes('const metadata =')){injected=true;await manager.evaluate('window.fixtureDecoy.focus();true');}return actualEvaluate(client,document,expression);};
  else await manager.evaluate("window.fixtureTarget.addEventListener('input',()=>{if(window.fixtureTarget.value==='')window.fixtureDecoy.focus();});true");
  try{
   await assert.rejects(agent.execute({type:'replaceText',data:{id:mark.id,text:'New'},targetObservation:mark.observationId}),mutation==='selection-race'?/Text replacement was not applied/:/Observed text target lost focus/);
   const result=await state();assert.equal(result.decoy,'Untouched');assert.equal(result.decoyInputs,0);assert.equal(result.enterKeys,0);assert.equal(result.text,mutation==='after-delete'?'':'Old');
   if(mutation==='selection-race'){assert.ok(injected);assert.equal(result.targetInputs,0);assert.equal(await manager.evaluate('window.fixtureDecoy.selectionStart === window.fixtureDecoy.selectionEnd'),true);}
   report.cases.push({scenario:mutation,type:'replaceText',decoyUnchanged:true,noEnter:true,selectionReceiverBound:mutation==='selection-race',partialOwnDeletion:mutation==='after-delete'});
  }finally{manager.evaluateInAgentDocument=actualEvaluate;}
 }
 report.passed=true;
}catch(error){report.passed=false;report.failure=safeAgentFailure(error);process.exitCode=1;}finally{await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,stage:report.stage,failure:report.failure,acceptance:'not-attested'}));app.exit(process.exitCode||0);}})();
