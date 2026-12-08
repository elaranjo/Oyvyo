// Renderer acceptance with a controlled transcript in the actual owning tab.
const { app, BrowserWindow } = require('electron');
const { mkdtempSync, mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const profile = mkdtempSync(path.join(tmpdir(), 'oyvyo-chat-reentry-'));
app.setPath('userData', profile);
const out = process.argv[2];
const theme = process.argv[3];
if (theme) {
  assert.ok(['light','dark'].includes(theme));
  writeFileSync(path.join(profile,'settings.json'),JSON.stringify({language:'pt-BR',useEmbeddedModels:false}));
}
assert.ok(out, 'Pass an evidence directory');
mkdirSync(out, { recursive: true });
require('../../dist/electron-main');
const tabs = require('../../dist/main/tabs');

async function until(label, read) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Timed out waiting for ' + label);
}

(async () => {
  await app.whenReady();
  const owner = await until('shell', () => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes('/ui/index.html')));
  const evaluate = code => owner.webContents.executeJavaScript(code);
  await until('preload and active tab', async () =>
    await evaluate("(async () => !!document.querySelector('.agent-toggle-btn') && !!(await window.electronBrowser.getTabList()).activeTabId)()"));
  if (theme) {
    await evaluate('window.electronBrowser.updateBrowserSettings({appearance:{theme:'+JSON.stringify(theme)+'}})');
    const loaded=new Promise(resolve => owner.webContents.once('did-finish-load',resolve));
    owner.webContents.reload();await loaded;
    await until('profile theme',()=>evaluate('document.documentElement.dataset.theme==='+JSON.stringify(theme)+" && !!document.querySelector('.agent-toggle-btn')"));
  }
  async function capture(name,selector) {
    if (!theme) return;
    const bounds=await evaluate(`(async()=>{
      const el=document.querySelector(${JSON.stringify(selector)});el.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const pane=document.querySelector('.agent-sidebar').getBoundingClientRect(), r=el.getBoundingClientRect();
      return {x:Math.ceil(pane.left),y:Math.ceil(pane.top),width:Math.floor(pane.width),height:Math.floor(pane.height),
        visible:r.bottom>pane.top && r.top<pane.bottom,overflow:el.scrollWidth-el.clientWidth};
    })()`);
    assert.ok(bounds.visible && bounds.width<=360 && bounds.overflow<=2,JSON.stringify(bounds));
    const {x,y,width,height}=bounds;
    writeFileSync(path.join(out,theme+'-'+name+'.png'),(await owner.webContents.capturePage({x,y,width,height})).toPNG());
  }
  const active = tabs.getActiveTab();
  const examples = [
    ['assistant', 'discovery', 'Li o programa da turma noturna.'],
    ['assistant', 'question', 'Qual turma devo verificar? Ambas cabem nas seis horas.'],
    ['user', 'answer', 'Verifique a turma noturna.'],
    ['assistant', 'guidance', 'Estou verificando os exercícios da turma noturna.'],
  ];
  // Older chat turns used content and had no task or interaction identifier.
  tabs.pushTabMessage(active.id, {id:'prior-turn', role:'assistant', content:'Conversa anterior.'});
  for (const [role, entryKind, text] of examples) {
    tabs.pushTabMessage(active.id, {id: 'test-' + entryKind, taskTurnId: 'panel-test', role, entryKind, text});
  }
  owner.webContents.send('tab-messages-updated', {tabId: active.id, messages: active.messages});
  const toggle = () => evaluate("document.querySelector('.agent-toggle-btn').click()");
  if (!await evaluate("!!document.querySelector('.agent-header')")) await toggle();
  const visibleSequence = async () => {
    const messages = await evaluate("Array.from(document.querySelectorAll('[data-message-role]'), el => el.innerText)");
    return messages[0]?.includes('Conversa anterior.') && examples.every((item, i) => messages[i+1]?.includes(item[2])) && messages;
  };
  await until('initial transcript', visibleSequence);
  await toggle();
  await until('closed panel', () => evaluate("!document.querySelector('.agent-header')"));
  await toggle();
  const reopened = await until('reopened transcript', visibleSequence);
  writeFileSync(path.join(out,'panel-reopened.png'), (await owner.webContents.capturePage()).toPNG());
  writeFileSync(path.join(out,'transcript.json'), JSON.stringify({source:'controlled transcript, actual Electron shell',reopened},null,2));
  console.log('PASS panel close/reopen', JSON.stringify(reopened));
  const surfaceId = 'course-review';
  const packet = (type, data) => ({version:'1.0', [type]:{surfaceId, ...data}});
  const surface = {id:surfaceId, fallback:'Escolha uma turma.', answers:{root:'Turma noturna'},
    messages:[packet('createSurface',{catalogId:'urn:oyvyo:chat:1'})]};
  const turn = { id:'interactive-turn', role:'assistant', text:'', interactionId:require('node:crypto').randomUUID(), surface };
  tabs.pushTabMessage(active.id, turn);
  const publish = () => owner.webContents.send('tab-messages-updated', {tabId:active.id, messages:active.messages});
  owner.webContents.send('agent-status',{busy:true});
  publish();
  await until('empty surface', () => evaluate("!!document.querySelector('[data-chat-surface]') && !document.querySelector('[data-chat-surface]').innerText"));
  const label = {id:'label',component:'Text',text:{'@path':'/label'}};
  surface.messages.push(packet('updateDataModel',{path:'/label', value:'Escolher turma'}),
    packet('updateComponents',{components:[{id:'root',component:'Button',child:'label',action:{event:{name:'answer'}}},label]}));
  publish();
  await until('bound button', () => evaluate("document.querySelector('[data-chat-surface] button')?.innerText === 'Escolher turma'"));
  surface.messages.push(packet('updateDataModel',{path:'/label',value:'Turma noturna'}));
  publish();
  await until('data update', () => evaluate("document.querySelector('[data-chat-surface] button')?.innerText === 'Turma noturna'"));
  await evaluate("document.querySelector('[data-chat-surface] button').click()");
  // This presentation-only fixture intentionally has no live task in main.
  // A stale-interaction response proves the click reached the actual chat IPC.
  await until('action reaches chat', () => evaluate("document.body.innerText.includes('Esta pergunta já mudou')"));
  surface.messages.push(packet('deleteSurface',{}));
  publish();
  await until('removed surface', () => evaluate("!document.querySelector('[data-chat-surface]')"));
  console.log('PASS A2UI create, update components, update data, return action and delete');
  const {addComparisonSource,applyComparisonFacts,chatCatalogId,composeChatSurface} = require('../../dist/agents/chat_surface');
  // Generate a local WebM with the same Chromium codecs used for playback.
  const clip = Buffer.from(await evaluate(`(async()=>{
    const c=document.createElement('canvas');c.width=16;c.height=16;
    const ctx=c.getContext('2d'),stream=c.captureStream(8),rec=new MediaRecorder(stream,{mimeType:'video/webm'});
    const parts=[];rec.ondataavailable=e=>parts.push(e.data);
    const done=new Promise(resolve=>rec.onstop=resolve);rec.start();
    for(let i=0;i<12;i++){ctx.fillStyle=i%2?'red':'blue';ctx.fillRect(0,0,16,16);await new Promise(r=>setTimeout(r,120));}
    rec.stop();await done;stream.getTracks().forEach(t=>t.stop());return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));
  })()`));
  const wave = Buffer.alloc(44+4*8000*2);
  wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(8000,24);
  wave.writeUInt32LE(16000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(wave.length-44,40);
  const mediaRequests=[];
  const server = require('node:http').createServer((req,res) => {
    mediaRequests.push(req.url);
    if (req.url === '/clip.webm') {res.setHeader('content-type','video/webm');res.end(clip);return;}
    if (req.url === '/clip.wav') {res.setHeader('content-type','audio/wav');res.end(wave);return;}
    if (req.url === '/schedule.png') {res.setHeader('content-type','image/png');res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAE0lEQVR4nGP4z8DA8B+MgBiZAwBnsgf546k5BQAAAABJRU5ErkJggg==','base64'));return;}
    res.setHeader('content-type','text/html; charset=utf-8');
    res.end('<title>Evidence</title><p>'+req.url+'</p>'+('<img alt="">').repeat(30)+
      '<span id="track">Entrevista de campo</span><audio preload="none" aria-labelledby="track"><source src="/clip.wav"></audio>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base = 'http://127.0.0.1:'+server.address().port;
    const comparison = {id:require('node:crypto').randomUUID(),fallback:'Courses',messages:[]};
    comparison.messages.push({version:'1.0',createSurface:{surfaceId:comparison.id,catalogId:chatCatalogId}});
    const sources = ['Design','Physics','Art'].map((title,i)=>({id:require('node:crypto').randomUUID(),title,
      url:base+'/course-'+i,excerpt:i===1?'Hours pending.':title+' requires 4 hours.'}));
    for (const source of sources.slice(0,2)) addComparisonSource(comparison,source);
    tabs.pushTabMessage(active.id,{id:'compare-fixture',role:'assistant',text:'Course comparison',surface:comparison});
    publish();
    await until('two sources',()=>evaluate("document.querySelectorAll('.chat-comparison-source label').length === 2"));
    await evaluate("document.querySelector('.chat-comparison-source input').click()");
    await evaluate("document.querySelector('.chat-comparison-source input').focus()");
    addComparisonSource(comparison,sources[2]);
    applyComparisonFacts(comparison,{fields:['Hours'],facts:[{source:sources[0].id,field:'Hours',quote:'4 hours'}]});
    publish();
    await until('selection survives reorder',()=>evaluate("Array.from(document.querySelectorAll('.chat-comparison-source label'),e=>[e.innerText,e.querySelector('input').checked]).map(([t,v])=>t+v).join(',')==='Artfalse,Designtrue,Physicsfalse'"));
    assert.equal(await evaluate("document.activeElement.closest('label')?.innerText"),'Design');
    assert.equal(await evaluate("document.querySelectorAll('.chat-result-tabs [role=tab]').length"),0);
    const design = {components:[
      {id:'root',component:'Tabs',tabs:[
        {title:'Material',child:'items'},{title:'Critérios',child:'criteria'},{title:'Andamento',child:'status'},
        {title:'Notas',child:'notes'},{title:'Notas',child:'other'}]},
      {id:'items',component:'SourceList'},{id:'criteria',component:'ResultsText',text:'differences'},
      {id:'status',component:'ResultsText',text:'summary'},{id:'notes',component:'Text',text:'Notas iniciais'},
      {id:'other',component:'Text',text:'Notas finais'}]};
    const layout = await composeChatSurface(comparison.id,comparison.fallback,design,'evidence',comparison.sources);
    assert.ok(layout);
    comparison.messages.push(layout.messages[1]);
    publish();
    await until('five agent-defined tabs',()=>evaluate("document.querySelectorAll('.chat-result-tabs [role=tab]').length === 5"));
    const selectedTab=()=>evaluate("document.querySelector('.chat-result-tabs [aria-selected=true]').textContent");
    assert.equal(await selectedTab(),'Material');
    await evaluate("document.querySelector('.chat-result-tabs button').focus()");
    for(const [key,label] of [['End','Notas'],['Right','Material'],['Left','Notas'],['Home','Material']]){
      owner.webContents.sendInputEvent({type:'keyDown',keyCode:key});
      owner.webContents.sendInputEvent({type:'keyUp',keyCode:key});
      await until('navigate '+key,async()=>await selectedTab()===label);
      if(key==='End') assert.match(await evaluate("document.querySelector('[role=tabpanel]').innerText"),/Notas finais/);
    }
    await evaluate("document.querySelectorAll('.chat-result-tabs [role=tab]')[1].click()");
    assert.match(await evaluate("document.querySelector('[data-chat-surface] [role=tabpanel]').innerText"),/Hours/);
    await evaluate("document.querySelectorAll('.chat-result-tabs [role=tab]')[2].click()");
    assert.match(await evaluate("document.querySelector('[data-chat-surface] [role=tabpanel]').innerText"),/3/);
    await capture('results','.chat-result-tabs');
    const reduced = {components:[{id:'root',component:'Tabs',tabs:[{title:'Progresso',child:'status'},{title:'Itens',child:'items'}]},
      {id:'status',component:'ResultsText',text:'summary'},{id:'items',component:'SourceList'}]};
    comparison.messages.push((await composeChatSurface(comparison.id,'Seleção',reduced,'evidence',comparison.sources)).messages[1]);
    publish();
    await until('selected pane survives rename and reorder',async()=>await selectedTab()==='Progresso');
    const single = {components:[{id:'root',component:'Tabs',tabs:[{title:'Itens',child:'items'}]},{id:'items',component:'SourceList'}]};
    comparison.messages.push((await composeChatSurface(comparison.id,'Seleção',single,'evidence',comparison.sources)).messages[1]);
    publish();
    await until('removed pane falls back to surviving tab',async()=>await selectedTab()==='Itens');
    assert.match(await evaluate("document.querySelectorAll('.chat-comparison-source')[2].innerText"),/Not stated|Não informado/);
    await evaluate("document.querySelectorAll('.chat-comparison-source summary')[1].click()");
    assert.match(await evaluate("document.querySelectorAll('.chat-comparison-source')[1].innerText"),/Design requires 4 hours/);
    await evaluate("document.querySelectorAll('.chat-comparison-source button')[1].click()");
    const evidenceTab = await until('source opens in correct tab',()=>[...tabs.getBrowserTabs().values()].find(tab=>tab.url===sources[0].url));
    assert.equal(tabs.getActiveTab().id,active.id);
    const {TASK_OBSERVATION} = require('../../dist/core/browser_task_runtime');
    const observed = await until('labelled recording after decorative images',async()=>{
      const snapshot = await evidenceTab.view.webContents.executeJavaScript(TASK_OBSERVATION);
      return snapshot.media.find(item=>item.kind==='audio' && item.description==='Entrevista de campo');
    });
    assert.equal(observed.url,base+'/clip.wav');
    writeFileSync(path.join(out,'comparison.png'), (await owner.webContents.capturePage()).toPNG());
    console.log('PASS comparison selection, reorder, exact source, unknown field');
    const {chatMedia} = require('../../dist/main/chat_media');
    const mediaScope = {windowId:active.windowId,profileId:active.profileId,partition:active.partition,
      conversation:active.messages,conversationOwnerId:active.groupId ? 'group-'+active.groupId : 'tab-'+active.id};
    const mediaSource = comparison.sources.find(s => s.title === 'Design');
    mediaSource.media = chatMedia.observe(mediaScope,mediaSource.url,'fixture-document',[
      {kind:'image',url:base+'/schedule.png',description:'Horário ilustrado',crop:{x:0.25,y:0,width:0.5,height:1}},
      {kind:'image',url:base+'/missing.png',description:'Horário alternativo'}
    ]);
    publish();
    await until('observed image caption',()=>evaluate("!!document.querySelector('.chat-evidence-media button')"));
    await evaluate("document.querySelector('.chat-evidence-media button').click()");
    await until('source crop',()=>evaluate("document.querySelector('.chat-evidence-media canvas')?.width===2"));
    assert.deepEqual(await evaluate("Array.from(document.querySelector('.chat-evidence-media canvas').getContext('2d').getImageData(0,0,1,1).data)"),[0,255,0,255]);
    await evaluate("document.querySelectorAll('.chat-evidence-media')[1].querySelector('button').click()");
    await until('missing image alternative',()=>evaluate("document.querySelectorAll('.chat-evidence-media')[1].querySelector('[role=status]') && document.querySelectorAll('.chat-evidence-media')[1].innerText.includes('Horário alternativo')"));
    mediaSource.media = chatMedia.observe(mediaScope,mediaSource.url,'fixture-document',[
      observed,
      {kind:'video',url:base+'/clip.webm',description:'Amostra de vídeo'},
      {kind:'video',url:base+'/dead.webm',description:'Vídeo indisponível'}
    ]);
    const mediaLayout = await composeChatSurface(comparison.id,'Entrevista e gravações',
      {components:[{id:'root',component:'Column',children:mediaSource.media.map((_,i)=>'recording'+i)},
        ...mediaSource.media.map((ref,i)=>({id:'recording'+i,component:'MediaReference',text:ref.id}))]},
      'evidence',comparison.sources);
    comparison.messages.push(mediaLayout.messages[1]);
    publish();
    await until('playback choices',()=>evaluate("document.querySelectorAll('.chat-evidence-media').length===3"));
    assert.equal(await evaluate("document.querySelector('.chat-evidence-media').closest('.chat-comparison-source')"),null);
    assert.ok(!mediaRequests.includes('/clip.wav') && !mediaRequests.includes('/clip.webm'));
    for(const [i,tag] of ['audio','video'].entries()){
      await evaluate("document.querySelectorAll('.chat-evidence-media')["+i+"].querySelector('button').click()");
      await until('playback ready',()=>evaluate("document.querySelector('.chat-evidence-media "+tag+"')?.readyState>=2"));
      assert.equal(await evaluate("document.querySelector('.chat-evidence-media "+tag+"').paused"),true);
      owner.focus();owner.webContents.focus();
      await evaluate("document.querySelector('.chat-evidence-media "+tag+"').closest('figure').querySelector('[data-playback]').focus()");
      const key=()=>{owner.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});owner.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});};
      key();await until('keyboard play '+tag,()=>evaluate("!document.querySelector('.chat-evidence-media "+tag+"').paused"));
      key();await until('keyboard pause',()=>evaluate("document.querySelector('.chat-evidence-media "+tag+"').paused"));
      if (tag==='audio') await evaluate("document.querySelector('.chat-evidence-media button').click()");
      else key();
    }
    await evaluate("document.querySelectorAll('.chat-evidence-media')[2].querySelector('button').click()");
    await until('video fallback',()=>evaluate("!!document.querySelectorAll('.chat-evidence-media')[2].querySelector('[role=status]')"));
    if (theme) {
      const ref = mediaSource.media[1].id;
      assert.equal(await evaluate('window.electronBrowser.chatMedia('+JSON.stringify(ref)+',false)'),true);
      await evaluate('window.electronBrowser.openPrivateWindow()');
      const isolated=await until('private shell',()=>BrowserWindow.getAllWindows().find(w=>w!==owner && w.webContents.getURL().includes('/ui/index.html')));
      const inspect=code=>isolated.webContents.executeJavaScript(code);
      await until('private tab ready',()=>inspect("!!window.electronBrowser && !!document.querySelector('.agent-toggle-btn')"));
      assert.ok(!await inspect('window.electronBrowser.chatMedia('+JSON.stringify(ref)+',true)'));
      assert.equal(await inspect("document.body.innerText.includes('Horário ilustrado')"),false);
      isolated.close();owner.focus();owner.webContents.focus();
    }
    chatMedia.revoke(active.messages);
    await until('private access revoked',()=>evaluate("!document.querySelector('.chat-evidence-media video,.chat-evidence-media audio,.chat-evidence-media img')"));
    delete mediaSource.media;publish();
    console.log('PASS scoped image, exact crop pixels, unavailable fallback, revoked preview');
  } finally { server.close(); }
  delete turn.interactionId;
  const formId = require('node:crypto').randomUUID();
  const {composeQuestionSurface,readSurfaceAnswer} = require('../../dist/agents/chat_surface');
  const question = 'Cidade, Dias (terça, quinta), Turno (manhã, noite), Bolsista?';
  const form = await composeQuestionSurface(formId,question,{fields:[
    {label:'Cidade',required:true,kind:'text'},
    {label:'Dias',required:true,kind:'multiple',options:['terça','quinta']},
    {label:'Turno',required:true,kind:'single',options:['manhã','noite']},
    {label:'Bolsista',required:false,kind:'checkbox'},
  ]});
  const formTurn = {id:'form-turn',role:'assistant',text:question,interactionId:formId,surface:form};
  tabs.pushTabMessage(active.id,formTurn);
  owner.webContents.send('agent-status',{busy:true});
  publish();
  const chat = require('../../dist/main/chat');
  const originalInput = chat.handleChatInput;
  const events = [];
  chat.handleChatInput = (input,...args) => {
    if (input?.surfaceEvent?.action.name === 'submitForm') events.push(input.surfaceEvent);
    return originalInput(input,...args);
  };
  await until('editable form',()=>evaluate("!!document.querySelector('.chat-question-form input:not(:disabled)')"));
  await capture('form','.chat-question-form');
  owner.focus();owner.webContents.focus();
  await evaluate("document.querySelector('.chat-question-form input').focus()");
  owner.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});owner.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  await until('keyboard focus enters choices',()=>evaluate("document.activeElement.matches('.chat-choice input:focus-visible')"));
  await capture('focus','.chat-question-form');
  await evaluate("document.querySelector('.chat-question-form input').focus()");
  form.formDraft={field_0:'Olinda'};publish();
  await until('partial text answer shown in form',()=>evaluate("document.querySelector('.chat-question-form input').value==='Olinda'"));
  await evaluate("document.querySelector('.chat-question-form input').select()");
  await owner.webContents.insertText('Recife');
  publish();
  await until('local correction survives presentation refresh',()=>evaluate("document.querySelector('.chat-question-form input').value==='Recife'"));
  await evaluate("for(const i of [0,1,0,2,3,4]) document.querySelectorAll('.chat-question-form .chat-choice input,.chat-question-form input[type=checkbox]:not(.chat-choice input)')[i].click()");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.chat-question-form input:not([type=text])'),e=>e.checked)"),[false,true,false,true,true]);
  assert.equal(events.length,0);
  await evaluate("document.querySelector('.chat-question-form button').click()");
  await until('single form response',()=>events.length===1);
  assert.equal(await readSurfaceAnswer(form,events[0]),'Cidade = Recife\nDias = quinta\nTurno = noite\nBolsista = true');
  const datedId = require('node:crypto').randomUUID();
  const datedQuestion = 'Data, Horário, Horas entre 2 e 8, Turmas entre 1 e 3';
  const dated = await composeQuestionSurface(datedId,datedQuestion,{fields:[
    {kind:'date',label:'Data',required:true},{kind:'time',label:'Horário',required:true},
    {kind:'range',label:'Horas',required:true,min:2,max:8},{kind:'number',label:'Turmas',required:true,min:1,max:3}
  ]});
  delete formTurn.interactionId;
  const datedTurn = {id:'dated-turn',role:'assistant',text:datedQuestion,interactionId:datedId,surface:dated};
  tabs.pushTabMessage(active.id,datedTurn);
  publish();
  const selector = '[data-chat-surface="'+datedId+'"]';
  await until('calendar input',()=>evaluate('!!document.querySelector('+JSON.stringify(selector+' input[type=date]')+')'));
  async function fill(type,label,value) {
    const sel = selector+' input[type='+type+'][aria-label="'+label+'"]';
    await evaluate('(()=>{const el=document.querySelector('+JSON.stringify(sel)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));})()');
  }
  const clickSend = () => evaluate('document.querySelector('+JSON.stringify(selector+' button')+').click()');
  await fill('date','Data','2027-02-28');
  await fill('time','Horário','23:59');
  await fill('number','Turmas','3');
  await clickSend();
  assert.equal(events.length,1);
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"),'Horas');
  assert.ok(await evaluate("!!document.getElementById(document.activeElement.getAttribute('aria-describedby'))"));
  await capture('error',selector+' form');
  await fill('range','Horas','5');
  await fill('range','Horas','2');
  assert.equal(await evaluate('document.querySelector('+JSON.stringify(selector+' input[type=number]')+').value'),'2');
  await fill('number','Horas','9');
  await clickSend();
  assert.equal(events.length,1);
  await fill('number','Horas','8');
  await clickSend();
  await until('calendar submission',()=>events.length===2);
  assert.equal(await readSurfaceAnswer(dated,events[1]),'Data = 2027-02-28\nHorário = 23:59\nHoras = 8\nTurmas = 3');
  delete datedTurn.interactionId;
  console.log('PASS local date/time, numeric limits, associated error, retained draft and precise range input');
  chat.handleChatInput = originalInput;
  delete formTurn.interactionId;
  console.log('PASS form edits, checkbox, multiple and single choices, single validated response');
  const reviewId=require('node:crypto').randomUUID();
  const reviewSurface = {id:reviewId,fallback:'Review class',review:{field_0:{label:'Class',value:'Morning'},field_1:{label:'Password'}},messages:[
    {version:'1.0',createSurface:{surfaceId:reviewId,catalogId:chatCatalogId}},
    {version:'1.0',updateComponents:{surfaceId:reviewId,components:[{id:'root',component:'Column',children:['field_0','field_1']},
      ...['field_0','field_1'].map(id=>({id,component:'ReviewField',text:id}))]}}]};
  tabs.pushTabMessage(active.id,{id:'review',role:'assistant',text:'Review class',interactionId:reviewId,surface:reviewSurface});
  owner.webContents.send('agent-status',{busy:true});
  publish();
  const reviewSelector = '[data-chat-surface="'+reviewId+'"]';
  const editor=reviewSelector+' form input';
  await until('named class editor',()=>evaluate('document.querySelector('+JSON.stringify(editor)+')?.labels[0]?.innerText.includes("Class")'));
  assert.match(await evaluate('document.querySelector('+JSON.stringify(reviewSelector)+').innerText'),/Password.*(hidden|oculto)/);
  await evaluate('document.querySelector('+JSON.stringify(editor)+').focus();document.querySelector('+JSON.stringify(editor)+').select()');
  await owner.webContents.insertText('Evening');
  await until('keyboard edit',()=>evaluate('document.querySelector('+JSON.stringify(editor)+').value==="Evening"'));
  await until('correction ready',()=>evaluate('!document.querySelector('+JSON.stringify(reviewSelector+' form button')+').disabled'));
  owner.focus();owner.webContents.focus();
  await evaluate('document.querySelector('+JSON.stringify(reviewSelector+' form button')+').focus()');
  await capture('review',reviewSelector);
  owner.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});
  owner.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});
  await until('keyboard correction reached chat',()=>evaluate("document.body.innerText.includes('Esta pergunta já mudou')"));
  writeFileSync(path.join(out,'review.png'), (await owner.webContents.capturePage()).toPNG());
  console.log('PASS named field, protected field and keyboard correction');
  owner.webContents.send('agent-permission-request', {
    id:'fixture-review', command:{type:'click'}, risk:'sensitive', description:'Confirmar a turma',
    destinationOrigin:'https://courses.example', expiresAt:Date.now()+60000,
  });
  const review = await until('native review controls', () => evaluate("document.querySelector('.decision-gate-card p')?.innerText"));
  assert.match(review, /destination|destino/i);
  assert.match(review, /decline|recus/i);
  console.log('PASS native review instruction', review);
  app.quit();
})().catch(error => { console.error(error); app.exit(1); });
