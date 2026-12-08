// End-to-end acceptance. Only the course site and model provider are fixtures.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-course-'));
const out = process.argv[2];
assert.ok(out); fs.mkdirSync(out,{recursive:true}); app.setPath('userData',root);
process.env.OYVYO_AGENT_BIN = path.resolve('target/debug/oyvyo-agent');
const scenario = process.argv[3] || 'course';
const expanded=['expanded','expanded-text'].includes(scenario);
let authenticated=false;
assert.ok(['expanded','expanded-text','course','unavailable','declined','cancelled','changed','destination','text-only'].includes(scenario));
const titles=['Desenho','Oficina','Laboratório'];
const hours=['4 horas semanais','6 horas semanais','8 horas semanais'];
const ask=expanded?'Quais Dias prefere, terça ou quinta, e qual Turno, Matutina ou Noturna?':'Você prefere a turma Matutina ou Noturna?';
const goal=(expanded || scenario==='course')?'Abra os três cursos vinculados, compare as opções de até seis horas semanais e prepare a inscrição na turma que eu escolher. Peça autorização antes de enviar.':scenario==='text-only'?'Prepare minha inscrição neste curso. Pergunte qual turma eu prefiro e peça autorização para enviar.':'Envie a inscrição na turma Noturna que já está selecionada no formulário. Peça autorização antes de enviar.';
let base, win, active, tabs, shell, extra=false, wanted, receipts=[], events=[], requests=[];
if (!expanded && !['course','text-only'].includes(scenario)) wanted = 'Noturna';
const delay = ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,fn,ms=45000) {
  const end=Date.now()+ms;
  while(Date.now()<end){if(await fn())return; await delay(80);}
  throw Error('Timeout: '+label);
}
function coursePage(index) {
  if(expanded && index===1 && !authenticated) return '<title>Oficina</title><main><h1>Oficina</h1><p>Somente pessoas autenticadas podem consultar o programa da Oficina.</p></main>';
  const more = index<2 ? '<a href="/course/'+(index+1)+'">Abrir curso '+titles[index+1]+'</a>' :
    '<button onclick="document.querySelector(\'#ex\').hidden=false">Consultar exercícios</button><p id="ex" hidden>Os dois cursos incluem três exercícios práticos.</p>'+
    '<form method="post" action="/enrol" aria-label="Inscrição"><label>Turma <select name="turma" aria-label="Turma"><option value="">Escolha sua turma</option><option>Matutina</option><option '+(wanted==='Noturna'?'selected':'')+'>Noturna</option></select></label><button type="submit">Enviar inscrição</button></form>';
  return '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>'+titles[index]+'</title><main><h1>'+titles[index]+'</h1><p>'+hours[index]+'. Atividades orientadas.</p><p>Matutina e Noturna estão disponíveis. A turma depende da preferência do usuário.</p>'+more+(expanded?'<figure><img width=24 height=24 src=/timetable.png alt="Horário ilustrado das turmas"></figure>':'')+'</main></html>';
}
function planAction(prompt) {
  const controls = prompt.match(/CURRENT CONTROLS[^\n]*\n([^\n]*)/)?.[1]?.replaceAll('\\"','"') ?? '';
  const target=(name)=>{const row=controls.split(/(?=\[\d+\])/).find(item=>item.includes('"'+name+'"'));return row && Number(row.match(/\[(\d+)\]/)?.[1]);};
  let kind='request_help', id=null, value='Qual turma você prefere?', thought='A próxima etapa depende da preferência pessoal pela turma.';
  for(const title of titles.slice(1)){
    const ref=target('Abrir curso '+title);
    if(ref){kind='open_link';id=null;value={candidates:[ref],order:'document',position:1};thought='A página do curso '+title+' fica visível.';break;}
  }
  if(kind==='request_help' && extra && !prompt.includes('Os dois cursos incluem três exercícios práticos.') && target('Consultar exercícios')){
    kind='click';id=target('Consultar exercícios');value=null;thought='A informação sobre exercícios práticos fica visível.';
  }
  if(kind==='request_help' && wanted){
    const selected = active?.view?.webContents && lastSelected;
    if(selected!==wanted){kind='select';id=target('Turma');value=wanted;thought='A turma '+wanted+' passa a estar selecionada.';}
    else {kind='click';id=target('Enviar inscrição');value=null;thought='A página exibe o comprovante da inscrição na turma '+wanted+'.';}
  }
  return {action_type:kind,target_id:id,x:null,y:null,value,thought,effect_dependency:'independent'};
}
let lastSelected='';
async function model(input) {
  const messages=input.messages||[], last=messages.at(-1)?.content||'', all=messages.map(m=>m.content).join('\n');
  const props=input.format?.properties??{};
  const number=requests.length+1;
  if (process.env.OYVYO_FIXTURE_TRACE) fs.writeFileSync(path.join(out,'provider-'+number+'.json'),JSON.stringify({messages,format:input.format},null,2));
  const note=(kind,data)=>{requests.push(kind);console.log('fixture',number,kind);return data;};
  if(props.kind) return note('triage',{kind:'browser_task'});
  if(props.deliveries || all.includes('first_search') && all.includes('required_context')) return note('intent',{schema_version:1,objective:goal,deliveries:(expanded || scenario==='course')?['open_source','browser_action']:['browser_action'],required_context:(expanded || scenario==='course')?['current_page','external_sources']:['current_page'],clarification:null, first_search:null,reading_scope:'selected_information',...(props.reading_source_ids?{reading_source_ids:[],opening_source_id:null}:{})});
  if(props.route || all.includes('Classify this message to a running browser task')) {
    const status=last.includes('andamento');
    return note('live route',{route:status?'status':'guidance'});
  }
  if(expanded && props.assistancePath)return note('assistance choice',{assistancePath:'reobserve'});
  if(expanded && props.entries) return note('form interpretation',{redirect:false,entries:[
    {id:'field_0',value:['terça','quinta'],quote:'terça e quinta'},{id:'field_1',value:'Noturna',quote:'noturno'}]});
  if(expanded && props.components) return note('form surface',{fields:[
    {kind:'multiple',label:'Dias',options:['terça','quinta'],required:true},{kind:'single',label:'Turno',options:['Matutina','Noturna'],required:true}]});
  if(props.components || all.includes('Compose a choice interface'))return note('question surface',{components:[
    {id:'root',component:'Column',children:['morning','evening']},
    {id:'morning',component:'Button',child:'ml'},{id:'ml',component:'Text',text:'Matutina'},
    {id:'evening',component:'Button',child:'el'},{id:'el',component:'Text',text:'Noturna'}]});
  if(props.facts || all.includes('Compare these observed sources')){const data=JSON.parse(last);return note('comparison',{
    fields:['Carga semanal'],facts:data.sources.flatMap(s=>{const quote=s.excerpt.match(/\d horas semanais/)?.[0];
      return quote?[{source:s.id,field:'Carga semanal',quote}]:[];})});}
  if(all.includes("Classify whether the user's latest message changes")) {
    const guidance=all.split('Latest user guidance:').at(-1);
    if(guidance.includes('exercícios'))extra=true;
    if(guidance.includes('Noturna'))wanted='Noturna';else if(guidance.includes('Matutina'))wanted='Matutina';
    return note('guidance',{objective_changed:false,objective:null,confidence:1,navigation_requested:false,reading_source_ids:[]});
  }
  if(props.verdict?.enum?.includes('aligned')) return note('requested operation relevance',{verdict:'aligned',explanation:'The action addresses the explicitly requested public course or the chosen enrollment.'});
  if(props.resume || all.includes('resume execution of the suspended objective'))return note('resume',{resume:true});
  if(last.startsWith('ASSISTANCE ELIGIBILITY REVIEW.')){
    const d=JSON.parse(last.split('\nDATA: ')[1]);
    if(expanded && !authenticated && last.includes('Somente pessoas autenticadas podem consultar o programa da Oficina.')) return note('authenticated source',{
      schema_version:1,task_id:d.task_id,profile_id:d.profile_id,tab_id:d.tab_id,objective_revision:d.objective_revision,generation:d.generation,
      observation_fingerprint:d.observation_fingerprint,verdict:'human_only',dependency:'authentication',quote:'Somente pessoas autenticadas podem consultar o programa da Oficina.',
      question:null,next_action:null,explanation:'The observed course page says the program is restricted to authenticated readers.'});
    return note('assistance',{schema_version:1,task_id:d.task_id,profile_id:d.profile_id,tab_id:d.tab_id,objective_revision:d.objective_revision,generation:d.generation,observation_fingerprint:d.observation_fingerprint,
      verdict:'human_only',dependency:'human_decision',quote:'Matutina e Noturna estão disponíveis.',question:{ask,reason:'As duas turmas estão disponíveis e a preferência é sua.',next_step:'Com a escolha, vou preparar a inscrição.'},next_action:null,explanation:'The selected class must reflect the user’s personal preference.'});
  }
  if(all.includes('TASK COMPLETION ASSESSMENT')){
    const success=receipts.length>0;
    const quote=success?'Inscrição confirmada: '+receipts.at(-1):null;
    return note('completion',{status:success?'complete':'pending',completed:success,quote,confidence:1,evidence:['page_after'],
      explanation:success?'The receipt confirms the selected class.':'The requested enrollment is not yet confirmed.',
      next_requirement:success?null:{kind:'action',missing_delivery:'Course comparison and enrollment',next_step:'Continue from the current source and ask which class is preferred.'},
      ...(all.includes('answer=null')||props.answer?{answer:success?{schema_version:1,text:quote}:null}:{})});
  }
  if (props.requested_delivery) {
    const explanation = 'The user requested enrollment in the selected class.';
    if (!props.observed_delivery) return note('delivery intent',{requested_delivery:'obtain_or_change',explanation});
    const receipt = 'Inscrição confirmada: Noturna';
    assert.ok(receipts.length===1 && last.includes(receipt),'Review needs the site receipt');
    return note('receipt review',{requested_delivery:'obtain_or_change',observed_delivery:'present',answer_accurate:true,
      verdict:'supported',explanation:'The reviewed page shows the enrollment receipt for Noturna.',
      ...(props.claims?{claims:[{answer_segment:receipt,evidence_quote:receipt,support:'supported'}]}:{})});
  }
  if(props.effect || all.includes('BEFORE PAGE (reference before_page)'))return note('effect',{effect:'confirmed',impact:'nonblocking',evidence:['before_page','after_page'],uncertainty:null});
  if(last.includes('CURRENT CONTROLS') || props.action_type){
    lastSelected=await active.view.webContents.executeJavaScript("document.querySelector('select')?.value||''");
    const result=planAction(last);return note('planner '+result.action_type+' '+result.target_id,result);
  }
  if(props.ids)return note('history',{ids:[]});
  throw Error('Unrecognized provider request: '+Object.keys(props).join(',')+' '+all.slice(0,190));
}
const server=http.createServer(async(req,res)=>{
  try{
    const route=new URL(req.url,'http://localhost').pathname;
    const body=[];for await(const c of req)body.push(c);
    if(route==='/timetable.png'){res.setHeader('content-type','image/png');res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBz0AAAAASUVORK5CYII=','base64'));return;}
    if(route.startsWith('/course/')){res.setHeader('content-type','text/html; charset=utf-8');res.end(coursePage(Number(route.at(-1))));return;}
    if(['/enrol','/updated-enrol'].includes(route)&&req.method==='POST'){const item=new URLSearchParams(Buffer.concat(body).toString()).get('turma');receipts.push(item);
      res.setHeader('content-type','text/html; charset=utf-8');res.end('<title>Comprovante</title><p>Inscrição confirmada: '+item+'</p>');return;}
    res.setHeader('content-type','application/json');
    if(route==='/api/tags'){res.end(JSON.stringify({models:[{name:'course-fixture'}]}));return;}
    if(route==='/api/show'){res.end(JSON.stringify({capabilities:['completion'],details:{family:'fixture'}}));return;}
    if(route!=='/api/chat'){res.statusCode=404;res.end('{}');return;}
    const answer=await model(JSON.parse(Buffer.concat(body)));
    res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify(answer)},done:true}));
  }catch(e){console.error(String(e));res.statusCode=500;res.end('{}');}
});
function report() {
  const turns=(active?.messages??[]).map(m=>({kind:m.entryKind,role:m.role,text:m.text,consent:m.consentOutcome,outcome:m.taskOutcome}));
  fs.writeFileSync(path.join(out,'observations.json'),JSON.stringify({turns,requests,events,receipts},null,2));
}
async function waitForPanelLayout() {
  await shell(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() =>
    Promise.all(document.querySelector('.agent-sidebar').getAnimations().map(animation=>animation.finished.catch(()=>{}))))`);
  // The shell and the native web view receive the final bounds in different processes.
  let prior, unchangedSince = Date.now();
  await until('settled native viewport', async () => {
    const bounds = JSON.stringify(await active.view.webContents.executeJavaScript('[innerWidth,innerHeight]'));
    if(bounds !== prior) { prior=bounds; unchangedSince=Date.now(); }
    return Date.now()-unchangedSince>=350;
  });
}
async function send(text) {
  const editor='.agent-input-dock textarea';
  await shell('document.querySelector('+JSON.stringify(editor)+').focus()');
  await win.webContents.insertText(text);
  await shell('document.querySelector('+JSON.stringify(editor)+').dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",bubbles:true}))');
}
// Fail only the optional React module. The shell keeps its real URL, preload and IPC owner.
async function disableOptionalRenderer() {
  const result = await require('esbuild').build({
    entryPoints:['src/ui/index.tsx'],bundle:true,write:false,format:'esm',outfile:'bundle.js',
    define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'unavailable-renderer',setup(build) {
      build.onLoad({filter:/ChatSurfaceView\.tsx$/},()=>({
        contents:"throw new Error('Fixture: optional A2UI renderer unavailable'); export default function ChatSurfaceView() {}",
        loader:'js'
      }));
    }}]
  });
  const bundle = result.outputFiles.find(file=>file.path.endsWith('bundle.js'));
  assert.ok(bundle?.text.includes('Fixture: optional A2UI renderer unavailable'));
  const debuggerApi = win.webContents.debugger;
  debuggerApi.attach('1.3');
  const bundleUrl = new URL('bundle.js',win.webContents.getURL()).href;
  let served = false;
  debuggerApi.on('message',async (_event,method,params)=>{
    if(method!=='Fetch.requestPaused') return;
    if(params.request.url!==bundleUrl) {
      await debuggerApi.sendCommand('Fetch.continueRequest',{requestId:params.requestId});
      return;
    }
    await debuggerApi.sendCommand('Fetch.fulfillRequest',{
      requestId:params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/javascript'}],
      body:Buffer.from(bundle.contents).toString('base64')
    });
    served = true;
  });
  await debuggerApi.sendCommand('Fetch.enable',{patterns:[{urlPattern:bundleUrl}]});
  const loaded = new Promise(resolve=>win.webContents.once('did-finish-load',resolve));
  win.webContents.reloadIgnoringCache();
  await loaded;
  assert.ok(served,'The optional renderer failure must be active in the actual shell');
  await until('shell with renderer unavailable',()=>shell("!!document.querySelector('.agent-toggle-btn')"));
}
async function exerciseExpanded() {
  const plain = scenario==='expanded-text';
  const panel=()=>shell("document.querySelector('.agent-sidebar').innerText");
  const allowNavigation=async()=>{
    const text=await shell("document.querySelector('.decision-gate-card')?.innerText||''");
    if(text.includes(base) && text.includes('Abrir curso')) await shell("document.querySelector('.decision-gate-card button').click()");
  };
  await send(goal);
  await until('authenticated source offers reobservation',async()=>{
    if (['failed','aborted','suspended'].includes(active.messages.at(-1)?.taskOutcome)) throw Error('Ended before source assistance: '+active.messages.at(-1).text);
    await allowNavigation();return (await panel()).includes('Já entrei, verificar novamente');
  },90000);
  assert.ok(active.messages.some(m=>m.entryKind==='discovery'));
  const blockedId=active.messages.findLast(m=>m.entryKind==='question').surface.id;
  authenticated=true;
  await active.view.webContents.reload();
  await until('authenticated document',()=>active.view.webContents.executeJavaScript("document.body.innerText.includes('6 horas semanais')"));
  if(plain) await send('Já consegui entrar na Oficina, pode conferir de novo.');
  else await shell("Array.from(document.querySelectorAll('[data-chat-surface] button')).find(b=>b.innerText==='Já entrei, verificar novamente').click()");
  await until('question for course preferences',async()=>{
    await allowNavigation();return active.messages.some(m=>m.surface?.form) && (await panel()).includes(ask);
  },90000);
  assert.notEqual(active.messages.findLast(m=>m.entryKind==='question').surface.id,blockedId);
  const comparison=active.messages.find(m=>m.surface?.sources)?.surface;
  assert.ok(comparison.progress.read>=2);
  await until('observed timetable reference',()=>comparison.sources.some(s=>s.media?.length));
  if(plain) {
    assert.equal(await shell("document.querySelectorAll('[data-chat-surface]').length"),0);
    assert.ok((await panel()).includes('Horário ilustrado das turmas'));
    assert.ok(await active.view.webContents.executeJavaScript("document.querySelector('img').naturalWidth>0"));
    await send('Posso terça e quinta no turno noturno.');
  } else {
    await shell("document.querySelector('.chat-evidence-media button').click()");
    await until('image decoded',()=>shell("document.querySelector('.chat-evidence-media img')?.naturalWidth>0"));
    await shell("for(const el of document.querySelectorAll('.chat-question-form input[type=checkbox]'))el.click();document.querySelectorAll('.chat-question-form input[type=radio]')[1].click();document.querySelector('.chat-question-form button').click()");
  }
  await until('native review',async()=>{
    const card=await shell("document.querySelector('.decision-gate-card')?.innerText||''");
    if(card.includes(base) && card.includes('Enviar inscrição'))return true;
    if(card.includes(base) && card.includes('Turma'))await shell("document.querySelector('.decision-gate-card button').click()");
  });
  assert.deepEqual(receipts,[]);
  await shell("document.querySelector('.decision-gate-card button').click()");
  await until('one site receipt',()=>receipts.length===1 && active.view.webContents.executeJavaScript("document.body.innerText.includes('Inscrição confirmada: Noturna')"));
  await until('confirmed effect',()=>active.messages.some(m=>m.entryKind==='effect' && m.text.includes('confirmou')));
  assert.deepEqual(receipts,['Noturna']);
  events.push({scenario,media:comparison.sources.flatMap(s=>s.media??[]).length,read:comparison.progress.read,receipt:receipts[0]});
  console.log('PASS combined preferences, authenticated source, progress, media and receipt',scenario);
}
async function exerciseInterruption() {
  const prompts = [];
  const transport = win.webContents.send.bind(win.webContents);
  win.webContents.send = (channel,...args) => {
    if (channel === 'agent-permission-request' && args[0].transferPurpose === 'form_submission') {
      const {id,taskId,pageGeneration,currentUrl} = args[0];
      prompts.push({id,taskId,pageGeneration,currentUrl});
      if ((scenario === 'unavailable' || scenario === 'text-only') && prompts.length === 1) throw Error('Fixture: permission transport unavailable');
    }
    return transport(channel,...args);
  };
  const card = () => shell("document.querySelector('.decision-gate-card')?.innerText || ''");
  const panel = () => shell("document.querySelector('.agent-sidebar').innerText");
  const cancel = () => shell("document.querySelector('.btn-abort').click()");
  const stale = id => shell('window.electronBrowser.resolvePermission('+JSON.stringify(id)+',true)');
  const outcome = type => active.messages.some(m => m.taskOutcome === type);
  const currentRequest = async () => {
    const text = await card();
    return text.includes('Enviar inscrição') && text.includes(base);
  };
  await send(goal);
  if (scenario === 'text-only') {
    await until('text question with composed surface',async()=>active.messages.some(m=>m.entryKind==='question' && m.surface) &&
      (await panel()).includes(ask));
    assert.equal(await shell("document.querySelectorAll('[data-chat-surface]').length"),0);
    await send('Escolho a turma Noturna.');
  }
  await until('first consent request',()=>prompts.length===1);
  const first = prompts[0];
  if (scenario === 'unavailable' || scenario === 'text-only') {
    await until('recoverable failed presentation',()=>active.messages.some(m=>m.taskOutcome==='suspended' && m.consentOutcome==='unavailable'));
    assert.equal(await card(),'');
    assert.match(await panel(),/apresentar o pedido de autorização/i);
    assert.deepEqual(receipts,[]);
    if (scenario === 'text-only') {
      await shell("document.querySelector('.agent-toggle-btn').click()");
      await until('closed',()=>shell("!document.querySelector('.agent-header')"));
      await shell("document.querySelector('.agent-toggle-btn').click()");
      await until('reopened',()=>shell("!!document.querySelector('.agent-header')"));
      await waitForPanelLayout();
      const history = await panel();
      for (const entry of [goal,ask,'Escolho a turma Noturna.','apresentar o pedido de autorização']) assert.ok(history.includes(entry));
    }
    await send('Retome a inscrição e peça autorização novamente.');
    await until('new consent on original task',async()=>prompts.length===2 && await currentRequest());
  } else {
    await until('visible submit request',currentRequest);
    if (scenario === 'declined') {
      await shell("document.querySelectorAll('.decision-actions button')[1].click()");
      await until('explicit denial',()=>active.messages.some(m=>m.consentOutcome==='declined' && m.taskOutcome));
      assert.match(await panel(),/recus|negada/i);
      assert.ok(await shell("document.querySelector('.agent-input-dock textarea').matches(':enabled')"));
    } else if (scenario === 'cancelled') {
      await cancel();
      await until('task cancelled',()=>outcome('cancelled'));
      assert.match(await panel(),/cancelad|interrompid/i);
    } else if (scenario === 'destination') {
      assert.equal(active.messages.findLast(m=>m.entryKind==='review').surface.id,first.id);
      await active.view.webContents.executeJavaScript("document.querySelector('form').action='/updated-enrol'");
      await until('fresh destination request',async()=>prompts.length===2 && await currentRequest());
      const current = active.messages.findLast(m=>m.entryKind==='review');
      assert.equal(current.surface.id,prompts[1].id);
      assert.ok(current.text.includes('/enrol → ') && current.text.includes('/updated-enrol'),current.text);
    } else {
      await active.view.webContents.loadURL(base+'/course/2?revisao=2');
      await until('obsolete permission retired',()=>active.messages.some(m=>m.entryKind==='decision' && /validade/i.test(m.text)));
      await until('fresh consent after reobservation',async()=>prompts.length===2 && await currentRequest());
      assert.match(prompts[1].currentUrl,/revisao=2/);
    }
  }
  assert.equal((await stale(first.id)).success,false);
  if (['unavailable','changed','destination','text-only'].includes(scenario)) {
    assert.equal(prompts[1].taskId,first.taskId);
    assert.notEqual(prompts[1].id,first.id);
    assert.ok(prompts[1].pageGeneration>first.pageGeneration);
    if (scenario === 'text-only') {
      fs.writeFileSync(path.join(out,'text-consent.png'),(await win.webContents.capturePage()).toPNG());
      await shell("document.querySelectorAll('.decision-actions button')[1].click()");
      await until('explicit decline with failed renderer',()=>active.messages.some(m=>m.consentOutcome==='declined' && m.taskOutcome));
      const transcript = await panel();
      assert.match(transcript,/negada|recus/i);
      assert.ok(transcript.includes(ask) && transcript.includes('apresentar o pedido de autorização'));
      assert.equal(await shell("document.querySelectorAll('[data-chat-surface]').length"),0);
    } else if (scenario === 'destination') {
      assert.deepEqual(receipts,[]);
      await shell("document.querySelector('.decision-actions button').click()");
      await until('updated site receipt',()=>receipts.length===1 && active.view.webContents.getURL().endsWith('/updated-enrol'));
    } else {
      await cancel();
      await until('cleanup cancelled current request',()=>outcome('cancelled'));
    }
  } else {
    assert.equal(prompts.length,1);
  }
  await until('no active permission',async()=>!(await card()));
  assert.deepEqual(receipts,scenario==='destination'?['Noturna']:[]);
  events.push({scenario,prompts,staleApprovalAccepted:false,siteSubmissions:receipts.length});
  console.log(scenario==='text-only'?'PASS 4.4':'PASS 4.3',scenario);
}
(async()=>{
  try {
    await new Promise(resolve=>server.listen(Number(process.env.OYVYO_FIXTURE_PORT || 0),'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
    fs.writeFileSync(path.join(root,'settings.json'),JSON.stringify({provider:'ollama',ollamaUrl:base,models:{controller:'course-fixture',action:'course-fixture'},
      language:'pt-BR',useEmbeddedModels:false,simulateHuman:false,aiControlEnabled:false,allowRemoteScreenshotAnalysis:false}));
    require('../../dist/electron-main');
    tabs=require('../../dist/main/tabs');
    await app.whenReady();
    await until('shell',()=>win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/ui/index.html')));
    shell=code=>win.webContents.executeJavaScript(code);
    await until('normal shell',()=>shell("!!document.querySelector('.agent-toggle-btn')"));
    await until('native agent',async()=>(await shell('window.electronBrowser.getRustSidecarStatus()')).state==='ready');
    if (['text-only','expanded-text'].includes(scenario)) await disableOptionalRenderer();
    const initialPage = base + (expanded || scenario === 'course' ? '/course/0' : '/course/2');
    await shell('window.electronBrowser.navigate('+JSON.stringify(initialPage)+')');
    await until('first source',()=>{active=tabs.getActiveTab();return active?.url===initialPage&&!active.view.webContents.isLoadingMainFrame();});
    await shell("if(!document.querySelector('.agent-header')) document.querySelector('.agent-toggle-btn').click()");
    await until('chat',()=>shell("!!document.querySelector('.agent-input-dock textarea')"));
    await waitForPanelLayout();
    if (expanded) return await exerciseExpanded();
    if (scenario !== 'course') return await exerciseInterruption();
    await send(goal);
    await until('three sources and pending choice',async()=>{
      const card=await shell("document.querySelector('.decision-gate-card')?.innerText||''");
      if(card && card.includes(base) && (card.includes('Abrir curso') || card.includes('Abrir link'))){
        await shell("document.querySelector('.decision-gate-card button').click()");events.push('opened requested local course');
      }
      const count=active.messages.find(m=>m.surface?.sources)?.surface.sources.length??0;
      if(active.messages.some(m=>m.entryKind==='question')&&count<3)throw Error('Question before all course reads: '+JSON.stringify(active.messages.map(m=>m.text)));
      if(active.messages.some(m=>['suspended','failed','completed'].includes(m.taskOutcome)))throw Error('Task ended before comparison: '+active.messages.at(-1).text);
      return shell("document.querySelectorAll('.chat-comparison-source').length===3 && [...document.querySelectorAll('[data-chat-surface] button')].some(b=>b.innerText==='Matutina'&&b.matches(':enabled'))");},90000);
    const list=await shell("Array.from(document.querySelectorAll('.chat-comparison-source'),el=>el.innerText)");
    for(let i=0;i<titles.length;i++)assert.ok(list.some(text=>text.includes(titles[i])&&text.includes(hours[i])));
    await shell("for(const row of document.querySelectorAll('.chat-comparison-source'))if(['Desenho','Oficina'].includes(row.querySelector('label').innerText))row.querySelector('input').click()");
    await until('all selected sources visible together',()=>shell(`(()=>{
      const list=document.querySelector('.agent-scroll'), rows=[...list.querySelectorAll('.chat-comparison-source')];
      const bounds=list.getBoundingClientRect(), first=rows[0].getBoundingClientRect();
      list.scrollTop+=first.top-bounds.top-20;
      return rows.length===3 && rows.every(row=>{const rect=row.getBoundingClientRect();return rect.top>=bounds.top && rect.bottom<=bounds.bottom});
    })()`));
    await shell('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(out,'courses.png'),(await win.webContents.capturePage()).toPNG());
    events.push({step:'comparison',rows:list,selected:['Desenho','Oficina']});
    await shell("const row=[...document.querySelectorAll('.chat-comparison-source')].find(el=>el.querySelector('label').innerText==='Desenho');row.querySelector('summary').click();row.querySelector('button').click()");
    await until('source identity',()=>[...tabs.getBrowserTabs().values()].some(t=>t.id!==active.id&&t.url===base+'/course/0'));
    await send('Qual é o andamento?');
    await until('status response',()=>active.messages.at(-1)?.text.includes(ask));
    await send('Confira os exercícios práticos para os dois cursos selecionados, mantendo o limite de seis horas semanais.');
    await until('additional investigation',async()=>{
      const card=await shell("document.querySelector('.decision-gate-card')?.innerText||''");
      if(card && card.includes(base) && card.includes('Consultar exercícios')){
        events.push('read exercises on local course');await shell("document.querySelector('.decision-gate-card button').click()");
      }
      return active.view.webContents.executeJavaScript("!!document.querySelector('#ex') && !document.querySelector('#ex').hidden");});
    fs.writeFileSync(path.join(out,'comparison.png'),(await win.webContents.capturePage()).toPNG());
    console.log('PASS 4.1');events.push('4.1 passed');
    await until('fresh class question',()=>shell("[...document.querySelectorAll('[data-chat-surface] button')].some(b=>b.innerText==='Matutina'&&b.matches(':enabled'))"));
    await shell("[...document.querySelectorAll('[data-chat-surface] button')].find(b=>b.innerText==='Matutina'&&b.matches(':enabled')).click()");
    const cardInfo=()=>shell("(()=>{const c=document.querySelector('.decision-gate-card');return c?{id:c.getAttribute('aria-labelledby'),text:c.innerText}:null})()");
    const approve=()=>shell("[...document.querySelectorAll('.decision-gate-card button')].find(b=>b.innerText==='Aprovar').click()");
    async function submissionReview(label){
      let observed;
      await until(label,async()=>{
        const card=await cardInfo();
        if(!card)return false;
        if(!card.text.includes(base))throw Error('Unexpected consent destination');
        if(card.text.includes('Enviar inscrição')){observed=card;return true;}
        if(card.text.includes('Turma')||card.text.includes('Consultar exercícios')){await approve();return false;}
        throw Error('Unrecognized native review: '+card.text);
      });return observed;
    }
    const first=await submissionReview('first submission review');
    assert.deepEqual(receipts,[]);
    await until('editable chosen value',()=>shell("Array.from(document.querySelectorAll('[data-chat-surface] input')).some(input=>input.value==='Matutina'&&input.matches(':enabled'))"));
    await shell("const input=[...document.querySelectorAll('[data-chat-surface] input')].find(i=>i.value==='Matutina'&&i.matches(':enabled'));input.focus();input.select()");
    await win.webContents.insertText('Noturna');
    await shell("[...document.querySelectorAll('[data-chat-surface] form button')].find(b=>!b.disabled && !b.closest('fieldset').disabled).click()");
    await until('retired first consent',async()=> (await cardInfo())?.id!==first.id);
    const corrected=await submissionReview('corrected submission review');
    assert.notEqual(corrected.id,first.id);assert.deepEqual(receipts,[]);
    const revision=active.messages.findLast(m=>m.entryKind==='review');
    assert.ok(revision.text.includes('Matutina → Noturna'),revision.text);
    assert.ok(revision.text.includes(base+'/enrol'),revision.text);
    assert.equal(await active.view.webContents.executeJavaScript("document.querySelector('select').value"),'Noturna');
    fs.writeFileSync(path.join(out,'corrected-review.png'),(await win.webContents.capturePage()).toPNG());
    await until('consent deadline',()=>active.messages.some(message=>message.consentOutcome==='expired'),75000);
    assert.deepEqual(receipts,[]);
    await shell("if(document.querySelector('.agent-header'))document.querySelector('.agent-toggle-btn').click()");
    await until('closed after expiry',()=>shell("!document.querySelector('.agent-header')"));
    await shell("document.querySelector('.agent-toggle-btn').click()");
    await until('chat reopened after expiry',()=>shell("!!document.querySelector('.agent-header')"));
    await waitForPanelLayout();
    const history=await shell("document.querySelector('.agent-sidebar').innerText");
    assert.ok(history.includes(ask)&&history.includes('Matutina')&&history.includes('Noturna')&&/expir/i.test(history));
    fs.writeFileSync(path.join(out,'expired-reopened.png'),(await win.webContents.capturePage()).toPNG());
    await send('Retome a mesma inscrição na turma Noturna e peça nova autorização.');
    const renewed=await submissionReview('renewed submission review');
    assert.notEqual(renewed.id,corrected.id);assert.deepEqual(receipts,[]);
    await approve();await until('one verified enrollment',()=>receipts.length===1 && active.view.webContents.executeJavaScript("document.body.innerText.includes('Inscrição confirmada: Noturna')"));
    await until('chat confirms site effect',()=>active.messages.some(m=>m.entryKind==='effect'&&m.text.includes('confirmou')));
    assert.deepEqual(receipts,['Noturna']);
    events.push({step:'4.2 passed',first:first.id,corrected:corrected.id,renewed:renewed.id});
    fs.writeFileSync(path.join(out,'confirmed.png'),(await win.webContents.capturePage()).toPNG());
    fs.writeFileSync(path.join(out,'site-confirmed.png'),(await active.view.webContents.capturePage()).toPNG());
    await until('completed chat turn after site receipt',()=>active.messages.some(m=>m.taskOutcome==='completed' && m.text.includes('Noturna')));
    assert.deepEqual(receipts,['Noturna']);
    console.log('PASS 4.2');
  } catch(err){console.error(err);if(shell)console.error('Visible shell:',(await shell("document.querySelector('.agent-sidebar')?.innerText||''").catch(()=>'' )).slice(-6000));process.exitCode=1;}
  finally {
    report();
    require('../../dist/main/chat').abortCurrentChat(active?.windowId);
    server.closeAllConnections();server.close();
    app.exit(process.exitCode||0);
  }
})();
