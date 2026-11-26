/* eslint-disable @typescript-eslint/no-var-requires */
const compiled = process.env.OYVYO_KEY_COMPILED === '1';
if (!compiled) require('ts-node/register/transpile-only');
const path = require('node:path');
const load = name => require(compiled ? path.resolve(__dirname, '../../dist', name)+'.js' : '../'+name);
const { app, BrowserWindow } = require('electron');
const { BrowserManager } = load('core/browser_manager');
const { HumanInteraction } = load('ai/human_interaction');
const { VisualPerceptionLayer } = load('ai/visual_perception');
const { ActionAgent } = load('agents/action_agent');
const { safeAgentFailure } = load('security/agent_failure');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const out = process.env.OYVYO_KEY_REPORT_DIR;
assert.ok(out, 'Use a fresh report directory');
fs.mkdirSync(out, { recursive: true });
assert.ok(!fs.existsSync(path.join(out, 'frozen-before-run.json')));
const files = ['src/agents/action_agent.ts','src/ai/human_interaction.ts','src/core/browser_manager.ts','src/ai/visual_perception.ts'];
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested',
  scriptSha256: sha(__filename), sourceSha256: Object.fromEntries(files.map(p => [p,sha(p)])),
  compiledSha256: compiled ? Object.fromEntries(['agents/action_agent','ai/human_interaction','core/browser_manager','ai/visual_perception'].map(p => ['dist/'+p+'.js',sha('dist/'+p+'.js')])) : {},
  compiledRuntime: compiled, typeScriptSourceViaTsNode: !compiled, nativeElectronCdp: true, realModelOrProvider: false, fullMainChatUi: false, cases: [] };
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-key-scope-')); app.setPath('userData',temp);
let win, manager;
(async () => {
 try {
  await app.whenReady();
  win = new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
  manager = new BrowserManager({maxConnectAttempts:1});
  let sequence=0;
  const fresh = async () => {
   await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(`<!doctype html><form id="form"><input id="target" aria-label="Public target" value="abc"><button id="send">Submit</button></form><input id="decoy" aria-label="Decoy"><span>${sequence++}</span><script>window.targetKeys=0;window.decoyKeys=0;window.submits=0;document.getElementById('target').onkeydown=()=>window.targetKeys++;document.getElementById('decoy').onkeydown=()=>window.decoyKeys++;document.getElementById('form').onsubmit=event=>{event.preventDefault();window.submits++;};</script>`));
   if(!manager.getClient()) assert.ok(await manager.attachToWebContents(win.webContents,'key-scope-fixture'));
   await manager.evaluateAgent("document.getElementById('target').focus();document.getElementById('target').setSelectionRange(3,3);true");
  };
  await fresh();
  const perception = new VisualPerceptionLayer(manager);
  const human = new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:expression=>manager.evaluateAgent(expression)});
  const agent = new ActionAgent({aiControl:{getMode:()=> 'AI'},humanInteraction:human,browserManager:manager,visualPerception:perception});
  const actualPress=human.pressKey.bind(human);
  const observe = async () => {
   report.stage='observe';
   const marks=await perception.markInteractiveElements({renderMarkers:false});
   const target=marks.find(mark=>mark.tagName.toLowerCase()==='input'&&mark.interactionContext?.active);
   assert.ok(target, 'The original focused target must be observed'); return target;
  };
  for(const key of ['Enter','Backspace']) {
   await fresh();const target=await observe();
   report.stage='positive-'+key;
   await agent.execute({type:'keyPress',data:{key},targetObservation:target.observationId});
   const state=await manager.evaluate("({targetKeys:window.targetKeys,decoyKeys:window.decoyKeys,submits:window.submits,text:document.getElementById('target').value})");
   report.lastPositiveState=state;
   assert.equal(state.targetKeys,1);assert.equal(state.decoyKeys,0);
   if(key==='Enter')assert.equal(state.submits,1);else assert.equal(state.text,'ab');
   report.cases.push({scenario:'positive',key,originalTargetReceivedKey:true,decoyUnchanged:true});
  }
  for(const mutation of ['focus','clone','cover','document','profile-roundtrip','retire-observation','scope-during-focus']) {
   for(const key of ['Enter','Backspace']) {
    await fresh();const target=await observe();report.stage=mutation+'-'+key;const client=manager.getClient(),originalInput=client.Input,events=[];
    client.Input=new Proxy(originalInput,{get:(object,property)=>property==='dispatchKeyEvent'?async params=>{events.push(params.type);return object.dispatchKeyEvent(params);}:Reflect.get(object,property)});
    let injected=false;const actualRead=perception.readLiveInteractionContext.bind(perception);
    human.pressKey=async(k,modifiers,options)=>{
     injected=true;
     if(mutation==='focus')await manager.evaluateAgent("document.getElementById('decoy').focus();true");
     else if(mutation==='clone')await manager.evaluateAgent("(()=>{const old=document.getElementById('target');const next=old.cloneNode(true);old.replaceWith(next);next.focus();return true})()");
     else if(mutation==='cover')await manager.evaluateAgent("(()=>{const r=document.getElementById('target').getBoundingClientRect();const cover=document.createElement('div');cover.style.cssText='position:fixed;background:black;z-index:999999;left:'+r.x+'px;top:'+r.y+'px;width:'+r.width+'px;height:'+r.height+'px';document.body.append(cover);return true})()");
     else if(mutation==='document')await fresh();
     else if(mutation==='profile-roundtrip'){const previous=manager.getProfileContext();manager.setProfileContext({id:'transient-key-fixture',partition:'private-key-fixture',status:'active',name:'Synthetic',isDefault:false});manager.setProfileContext(previous);}
     else if(mutation==='scope-during-focus')perception.readLiveInteractionContext=async(...args)=>{const result=await actualRead(...args);const previous=manager.getProfileContext();manager.setProfileContext({id:'during-focus-fixture',partition:'private-during-focus',status:'active',name:'Synthetic',isDefault:false});manager.setProfileContext(previous);return result;};
     else await perception.unmarkElements();
     await actualPress(k,modifiers,options);
    };
    try {
     await assert.rejects(agent.execute({type:'keyPress',data:{key},targetObservation:target.observationId}),/Keyboard (?:document or scope changed|observation or focus expired)/);
     assert.ok(injected);assert.deepEqual(events,[]);
     const state=await manager.evaluate("({decoyKeys:window.decoyKeys,submits:window.submits,text:document.getElementById('target').value})");
     assert.equal(state.decoyKeys,0);assert.equal(state.submits,0);assert.equal(state.text,'abc');
     report.cases.push({scenario:mutation,key,lateMutationObserved:true,noKeyEvents:true,decoyUnchanged:true,noSubmit:true});
    } finally {human.pressKey=actualPress;perception.readLiveInteractionContext=actualRead;client.Input=originalInput;}
   }
  }
  report.passed=true;
 } catch(error) {report.passed=false;report.failure=safeAgentFailure(error);process.exitCode=1;}
 finally {
  await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();fs.rmSync(temp,{recursive:true,force:true});
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failure:report.failure,acceptance:'not-attested'}));app.exit(process.exitCode||0);
 }
})();
