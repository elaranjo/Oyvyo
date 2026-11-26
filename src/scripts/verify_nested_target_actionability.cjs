const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager'),{VisualPerceptionLayer}=require('../../dist/ai/visual_perception'),{ActionAgent}=require('../../dist/agents/action_agent'),{HumanInteraction}=require('../../dist/ai/human_interaction');
assert(process.env.OYVYO_NESTED_TARGET_DIR);const out=path.resolve(process.env.OYVYO_NESTED_TARGET_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const modules=['ai/actionability','ai/visual_perception','ai/human_interaction','agents/action_agent','core/browser_manager'];
const report={schemaVersion:1,passed:false,actualChromiumInput:true,actualPerceptionAgent:true,models:false,rust:false,chatUi:false,acceptance:'not-attested',cases:[],frozenSha256:Object.fromEntries([__filename,...modules.flatMap(m=>['src/'+m+'.ts','dist/'+m+'.js'])].map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-nested-target-'));app.setPath('userData',temp);app.on('window-all-closed',()=>{});let win,manager;
(async()=>{try{
 await app.whenReady();win=new BrowserWindow({show:true,width:640,height:440,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});
 const perception=new VisualPerceptionLayer(manager),human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:e=>manager.evaluateAgent(e)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},browserManager:manager,visualPerception:perception,humanInteraction:human});
 const children={button:'<button id="child">Nested</button>',input:'<input id="child" value="public">',anchor:'<a id="child" href="#fixture">Nested</a>',select:'<select id="child"><option>Nested</option></select>',role:'<span id="child" role="button">Nested</span>',onclick:'<span id="child" onclick="window.childActivations++">Nested</span>',focusable:'<span id="child" tabindex="0">Nested</span>',span:'<span id="child">Decorative</span>',svg:'<svg id="child" viewBox="0 0 120 60"><rect width="120" height="60" fill="gray"/></svg>'};
 for(const mode of ['button','input','anchor','select','role','onclick','focusable','shadow-button','span','svg','shadow-span']){
  const positive=['span','svg','shadow-span'].includes(mode),shadow=mode.startsWith('shadow-');const inner=children[shadow?mode.slice(7):mode];
  const child=shadow?'<span id="host"></span>':inner;
  const styles='#target{position:absolute;left:20px;top:20px;width:120px;height:60px;background:#ddd}#child,#host{position:absolute;inset:0;display:block;width:120px;height:60px;box-sizing:border-box;border:0;margin:0;padding:0}';
  const script='window.outerActivations=0;window.childActivations=0;window.clicks=[];'+(shadow?'document.getElementById("host").attachShadow({mode:"open"}).innerHTML='+JSON.stringify('<style>'+styles+'</style>'+inner)+';':'')+'document.addEventListener("click",e=>clicks.push(e.composedPath().some(n=>n.id==="child")),true);';
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><style>'+styles+'</style><div id="target" role="button" tabindex="0" aria-label="Public outer" onclick="window.outerActivations++">'+child+'</div><script>'+script+'</script>'));
  if(!manager.getClient())assert(await manager.attachToWebContents(win.webContents,'nested-target'));
  const marks=await perception.markInteractiveElements({renderMarkers:false,requireCurrent:true}),mark=marks.find(m=>m.ariaLabel==='Public outer');assert(mark);
  const current=await perception.isElementCurrent(mark.id,'click',mark.observationId);
  let presses=0,error;const send=win.webContents.debugger.sendCommand.bind(win.webContents.debugger);
  win.webContents.debugger.sendCommand=async(method,args)=>{if(method==='Input.dispatchMouseEvent'&&args.type==='mousePressed')presses++;return send(method,args);};
  try{await agent.execute({type:'clickId',data:{id:mark.id},targetObservation:mark.observationId});}catch(e){error=e.message;}finally{win.webContents.debugger.sendCommand=send;}
  const state=await win.webContents.executeJavaScript('({outer:outerActivations,child:childActivations,clicks:clicks.length,childHit:clicks.some(Boolean)})');
  if(mode==='select'){await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',windowsVirtualKeyCode:27});}
  const passed=positive?current&&presses===1&&state.outer===1:!current&&presses===0&&state.clicks===0&&Boolean(error);
  report.cases.push({mode,passed,independentChild:!positive,sourceCurrent:current,presses,state,error});
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();report.closedNativeSurfaces=!win||win.isDestroyed();
 try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failed:report.cases.filter(c=>!c.passed).map(c=>c.mode),error:report.error}));app.exit(process.exitCode||0);
}})();
