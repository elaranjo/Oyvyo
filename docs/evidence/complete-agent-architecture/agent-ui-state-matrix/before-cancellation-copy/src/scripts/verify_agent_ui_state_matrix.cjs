/* Presentation matrix: actual main/preload/React, own-main fixture envelopes.
 * No backend task/model/permission decision is inferred from these messages. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),CDP=require('chrome-remote-interface');
const [outArg,locale,candidateArg]=process.argv.slice(2);assert.ok(outArg&&candidateArg&&['en','pt-BR'].includes(locale));
const out=path.resolve(outArg),candidate=JSON.parse(fs.readFileSync(candidateArg));fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),files={...candidate.compiledSha256,[__filename]:sha(__filename),[path.resolve(candidateArg)]:sha(candidateArg)};
for(const [p,h]of Object.entries(files))assert.equal(sha(p),h,p);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-ui-states-')),profile=path.join(root,'profile');fs.mkdirSync(profile);
fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({provider:'ollama',ollamaUrl:'http://127.0.0.1:1',models:{controller:'fixture',planning:'fixture',action:'fixture',perception:'fixture'},language:locale,useEmbeddedModels:false,simulateHuman:false,aiControlEnabled:false,allowRemoteScreenshotAnalysis:false}));
const report={schemaVersion:1,passed:false,locale,temporaryRoot:root,fixtureProgressMessagesPermissions:true,actualTaskOrModel:false,actualMainPreloadReact:true,packaged:false,cases:[],frozenSha256:files,acceptance:'not-attested'};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
let child,main,ui,sidecarPid;const logs=[],delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function port(){const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function evaluate(client,expression){const r=await client.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;}
async function wait(label,fn){const end=Date.now()+45000;let last;while(Date.now()<end){try{const value=await fn();if(value)return value;}catch(e){last=e;}assert.equal(child.exitCode,null);await delay(50);}throw Error('Timeout '+label+(last?': '+last.message:''));}
const rows=()=>execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8'}).split('\n').flatMap(line=>{const m=line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);return m?[{pid:+m[1],parent:+m[2],command:m[3]}]:[];});
(async()=>{try{
 const debug=await port(),inspect=await port(),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;
 child=spawn(require('electron'),['--inspect=127.0.0.1:'+inspect,path.resolve('dist/electron-main.js'),'--user-data-dir='+profile,'--remote-debugging-port='+debug,'--remote-debugging-address=127.0.0.1','--disable-background-networking'],{env,stdio:['ignore','pipe','pipe']});for(const stream of[child.stdout,child.stderr])stream.on('data',b=>logs.push(b.toString()));
 const mt=await wait('inspector',async()=>(await CDP.List({port:inspect})).find(t=>t.type==='node'));main=await CDP({target:mt.webSocketDebuggerUrl});
 const target=await wait('renderer',async()=>(await CDP.List({port:debug})).find(t=>t.type==='page'&&t.url.includes('/dist/ui/index.html')));ui=await CDP({port:debug,target});
 await wait('normal preload',()=>evaluate(ui,"typeof window.electronBrowser?.createTab==='function'&&Boolean(document.querySelector('.agent-toggle-btn'))"));
 await wait('sidecar',async()=>(await evaluate(ui,'window.electronBrowser.getRustSidecarStatus()')).state==='ready');
 assert.equal((await evaluate(ui,'window.electronBrowser.getSettings()')).settings.language,locale);
 sidecarPid=rows().find(r=>r.parent===child.pid&&r.command.includes(path.resolve('target/release/oyvyo-agent')))?.pid;assert.ok(sidecarPid);
 await evaluate(ui,"(()=>{const button=document.querySelector('.agent-toggle-btn');if(!button.classList.contains('active'))button.click();return true})()");
 await wait('locale',()=>evaluate(ui,`document.documentElement.lang===${JSON.stringify(locale)}`));
 let previous=-1,stable=0;await wait('panel geometry',async()=>{const width=await evaluate(ui,"document.querySelector('.agent-header')?.getBoundingClientRect().width||0");stable=width>=180&&Math.abs(width-previous)<.1?stable+1:0;previous=width;return stable>=3;});
 const send=async(channel,data)=>evaluate(main,`(()=>{const w=process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/dist/ui/index.html'));if(!w)throw Error('Own renderer absent');w.webContents.send(${JSON.stringify(channel)},${JSON.stringify(data)});return true})()`);
 const status=data=>send('agent-status',data);
 const labels=locale==='en'?{observation:'Observing the page…',planning:'Planning…',execution:'Executing an action…',verification:'Checking the result…',recovery:'Reassessing the approach…',escalation:'Consulting another assessor…',assistance:'Waiting for your help',suspended:'Task suspended',complete:'Finalizing delivery…',permission:'Waiting for your approval',native_input_active:'Waiting for your interaction',task_tab_inactive:'Waiting for the task tab',idle:'Autonomous copilot'}:{observation:'Observando a página…',planning:'Planejando…',execution:'Executando uma ação…',verification:'Verificando o resultado…',recovery:'Reavaliando a estratégia…',escalation:'Consultando outro avaliador…',assistance:'Aguardando sua ajuda',suspended:'Tarefa suspensa',complete:'Finalizando a entrega…',permission:'Aguardando sua aprovação',native_input_active:'Aguardando sua interação',task_tab_inactive:'Aguardando a aba da tarefa',idle:'Copiloto Autônomo'};
 const capture=async name=>{const shot=await ui.Page.captureScreenshot({format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));};
 const observe=async(name,label,busy)=>{
  await wait(name,()=>evaluate(ui,`document.querySelector('.agent-activity-label')?.textContent===${JSON.stringify(label)}`));
  const value=await evaluate(ui,"(()=>{const head=document.querySelector('.agent-header'),status=document.querySelector('.agent-activity-label'),input=document.querySelector('.agent-input-dock textarea'),r=status.getBoundingClientRect(),h=head.getBoundingClientRect(),badge=document.querySelector('.agent-status-tag').getBoundingClientRect(),i=input.getBoundingClientRect();return {label:status.textContent,tooltip:status.title,inside:r.top>=h.top&&r.bottom<=h.bottom&&r.right<=badge.left+1,inputEnabled:!input.disabled&&i.width>0&&i.height>0,hasStop:Boolean(document.querySelector('.btn-abort')),noPrivateAction:!head.textContent.includes('OLD_PRIVATE_ACTION')}})()");
  assert.equal(value.label,label);assert.equal(value.tooltip,label);assert.ok(value.inside&&value.inputEnabled&&value.noPrivateAction);assert.equal(value.hasStop,busy);report.cases.push({name,...value});
 };
 for(const phase of ['observation','planning','execution','verification','recovery','escalation','assistance','suspended','complete']){
  const progress=phase==='execution'?{type:'commandStart',index:0,total:1,command:{type:'click'},attempt:1}:phase==='assistance'?{type:'waitingForHelp',message:'Synthetic public assistance'}:phase==='suspended'?{type:'suspended',taskId:'fixture-task',objectiveRevision:1,stepCount:1,reason:'global_action_budget'}:{type:'phase',phase,round:1};
  await status({busy:true,lastAction:'OLD_PRIVATE_ACTION',progress});await observe(phase,labels[phase],true);
  assert.equal(await evaluate(ui,"Boolean(document.querySelector('[data-task-outcome=completed]'))"),false);
  if(['assistance','complete'].includes(phase))await capture(phase);
 }
 await status({busy:true,progress:{type:'phase',phase:'PRIVATE_UNKNOWN',round:1}});await observe('unknown-preserves-current',labels.complete,true);
 const permission={id:'fixture-approval',command:{type:'click'},risk:'sensitive',description:'Public fixture',currentUrl:'https://example.test/',destinationOrigin:'https://example.test',transferPurpose:'form_submission',taskId:'fixture-task',actionId:'fixture-action',pageGeneration:7,expiresAt:Date.now()+60000};
 await send('agent-permission-request',{...permission,id:'malformed-risk',risk:{toString:'PRIVATE_RISK_MARKER'}});await observe('malformed-risk',labels.permission,true);
 const unknownRisk=await evaluate(ui,"(()=>{const card=document.querySelector('.decision-gate-card');return {label:card.querySelector('.risk-unknown')?.textContent,noPrivateMarker:!card.outerHTML.includes('PRIVATE_RISK_MARKER')}})()");assert.equal(unknownRisk.label,locale==='en'?'Unclassified':'Não classificado');assert.ok(unknownRisk.noPrivateMarker);report.unknownRisk=unknownRisk;
 await send('agent-permission-settled',{requestId:'malformed-risk',approved:true});await wait('malformed risk retirement',()=>evaluate(ui,"!document.querySelector('.decision-gate-card')"));
 await send('agent-permission-request',permission);await observe('approval',labels.permission,true);
 const details=await evaluate(ui,"(()=>{const card=document.querySelector('.decision-gate-card');return {labels:[...card.querySelectorAll('.decision-gate-details span')].map(n=>n.textContent),risk:card.querySelector('.risk-sensitive')?.textContent,buttons:[...card.querySelectorAll('button')].map(b=>({text:b.textContent,enabled:!b.disabled})),text:card.textContent}})()");
 const expected=locale==='en'?['Action','Target','Page','Destination origin','Operation','Risk','Task','Reference','Expires']:['Ação','Alvo','Página','Origem de destino','Operação','Risco','Tarefa','Referência','Expira'];assert.deepEqual(details.labels,expected);assert.equal(details.risk,locale==='en'?'Sensitive':'Sensível');assert.ok(details.buttons.length===2&&details.buttons.every(b=>b.enabled));assert.ok(details.text.includes(locale==='en'?'generation 7':'geração 7'));report.permission=details;await capture('approval');
 for(const reason of ['native_input_active','task_tab_inactive']){
  await status({busy:true,progress:{type:'interactionWait',waiting:true,reason,taskId:'fixture-task',objectiveRevision:1,generation:7}});await observe(reason,labels[reason],true);
  await status({busy:true,progress:{type:'interactionWait',waiting:false,reason,taskId:'fixture-task',objectiveRevision:1,generation:7}});await observe(reason+'-release-keeps-approval',labels.permission,true);
 }
 await send('agent-permission-settled',{requestId:'foreign',approved:true});assert.ok(await evaluate(ui,"Boolean(document.querySelector('.decision-gate-card'))"));
 await send('agent-permission-settled',{requestId:permission.id,approved:true});await wait('approval retirement',()=>evaluate(ui,"!document.querySelector('.decision-gate-card')"));await observe('retired-approval',labels.observation,true);
 const outcomeLabels=locale==='en'?{suspended:'Task suspended',cancelled:'Task cancelled',failed:'Task failed',delivery_pending:'Delivery not yet confirmed',completed:'Task completed'}:{suspended:'Tarefa suspensa',cancelled:'Tarefa cancelada',failed:'Falha na tarefa',delivery_pending:'Entrega ainda não confirmada',completed:'Tarefa concluída'};
 for(const outcome of ['suspended','cancelled','failed','delivery_pending','completed']){
  await status({busy:false,lastAction:'idle'});await observe('idle-'+outcome,labels.idle,false);
  await send('tab-messages-updated',{messages:[{id:'fixture-message',role:'assistant',text:'Synthetic public fixture',taskOutcome:outcome,success:true,plan:[{id:'step',description:'Public step',action:'click',status:'completed',successCriteria:'Observed public state'}]}]});
  await wait(outcome,()=>evaluate(ui,`document.querySelector('[data-task-outcome="${outcome}"]')?.textContent===${JSON.stringify(outcomeLabels[outcome])}`));
  const result=await evaluate(ui,"(()=>{const badge=document.querySelector('[data-task-outcome]'),r=badge.getBoundingClientRect(),goals=document.querySelector('.goals-summary-card')?.textContent||'';return {badge:badge.textContent,visible:r.width>0&&r.height>0,goals}})()");assert.ok(result.visible);assert.equal(result.goals.includes(locale==='en'?'All goals achieved':'Todas as metas atingidas'),outcome==='completed');report.cases.push({name:outcome,...result});if(['suspended','cancelled','delivery_pending'].includes(outcome))await capture(outcome);
 }
 const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));await main.close();main=undefined;await ui.Browser.close().catch(()=>{});report.exit=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(report.exit,{code:0,signal:null});assert.ok(!rows().some(r=>r.pid===sidecarPid));report.sidecarAbsentAfterMainExit=true;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 await main?.close().catch(()=>{});await ui?.close().catch(()=>{});
 if(child?.exitCode===null){child.kill('SIGTERM');report.forcedCleanup=true;await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');}
 report.ownRootProcesses=rows().filter(r=>r.command.includes(root));if(report.ownRootProcesses.length||report.forcedCleanup){report.passed=false;process.exitCode=1;}
 if(!report.ownRootProcesses.length){fs.rmSync(root,{recursive:true,force:true});report.temporaryRootRemoved=!fs.existsSync(root);}
 report.frozenInputsUnchanged=Object.entries(files).every(([p,h])=>sha(p)===h);if(!report.frozenInputsUnchanged){report.passed=false;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'app.log'),logs.join(''));fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,locale,cases:report.cases.length,error:report.error}));
}})();
