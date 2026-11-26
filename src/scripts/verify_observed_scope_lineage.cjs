const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager'),{VisualPerceptionLayer}=require('../../dist/ai/visual_perception'),{ActionAgent}=require('../../dist/agents/action_agent'),{HumanInteraction}=require('../../dist/ai/human_interaction');
assert(process.env.OYVYO_SCOPE_LINEAGE_DIR);const out=path.resolve(process.env.OYVYO_SCOPE_LINEAGE_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,...['ai/visual_perception','agents/action_agent','ai/human_interaction','core/browser_manager','core/agent_world'].flatMap(m=>['src/'+m+'.ts','dist/'+m+'.js'])];
const report={schemaVersion:1,passed:false,actualChromiumInput:true,actualManagerPerceptionAgent:true,models:false,rust:false,chatUi:false,acceptance:'not-attested',cases:[],frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-observed-scope-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});let win,other,manager;
(async()=>{try{
 await app.whenReady();win=new BrowserWindow({show:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});other=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});await other.loadURL('data:text/html,<button>Other tab</button>');
 manager=new BrowserManager({maxConnectAttempts:1});
 const perception=new VisualPerceptionLayer(manager),human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:e=>manager.evaluateAgent(e)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},browserManager:manager,visualPerception:perception,humanInteraction:human});
 const detour=()=>{const old=manager.getProfileContext();manager.setProfileContext({id:'scope-detour',partition:'scope-detour',name:'Fixture',isDefault:false,status:'active'});manager.setProfileContext(old);};
 const observe=()=>perception.markInteractiveElements({renderMarkers:false,requireCurrent:true});
 for(const mode of ['profile-click','profile-type','profile-select','profile-key','tab-click','late-query','late-context','late-collection']){
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><button id="target">Public target</button><input id="edit" aria-label="Public edit"><select id="select" aria-label="Public select"><option value="one">One</option><option value="two">Two</option></select><input id="decoy" value="Untouched"><script>window.events=[];for(const type of ["mousedown","keydown","input","change"])document.addEventListener(type,e=>events.push({type,target:e.target.id}));</script>'));
  if(!manager.getClient())assert(await manager.attachToWebContents(win.webContents,'scope-origin'));
  if(mode==='profile-key')await manager.evaluate('document.getElementById("edit").focus();true');
  let marks=await observe(),mark=marks.find(m=>mode==='profile-type'||mode==='profile-key'?m.ariaLabel==='Public edit':mode==='profile-select'?m.ariaLabel==='Public select':m.text==='Public target');assert(mark);
  const before=manager.getAgentScopeRevision();let blocked=false,error,injected=false;
  const command=m=>mode==='profile-type'?{type:'replaceText',data:{id:m.id,text:'New'},targetObservation:m.observationId}:mode==='profile-select'?{type:'selectOption',data:{id:m.id,value:'two'},targetObservation:m.observationId}:mode==='profile-key'?{type:'keyPress',data:{key:'Enter'},targetObservation:m.observationId}:{type:'clickId',data:{id:m.id},targetObservation:m.observationId};
  if(mode.startsWith('profile-'))detour();
  if(mode==='tab-click'){assert(await manager.attachToWebContents(other.webContents,'scope-other'));assert(await manager.attachToWebContents(win.webContents,'scope-origin'));}
  if(mode.startsWith('late-')){
    const evaluate=manager.evaluateAgent.bind(manager);
    manager.evaluateAgent=async(expression)=>{const value=await evaluate(expression);if(!injected&&((mode==='late-collection'&&expression.includes('return marked;'))||(mode!=='late-collection'&&expression.includes('const target = window.__oyvyoTargets')))){injected=true;detour();}return value;};
    try{
      if(mode==='late-query')blocked=await perception.isElementCurrent(mark.id,'click',mark.observationId)===false;
      else if(mode==='late-context')blocked=await perception.readLiveInteractionContext(mark.id,mark.observationId)===undefined;
      else try{await observe();}catch(e){error=e.message;blocked=/unavailable or superseded/.test(error);}
    }finally{manager.evaluateAgent=evaluate;}
  }else try{await agent.execute(command(mark));}catch(e){error=e.message;blocked=true;}
  const events=await win.webContents.executeJavaScript('events');const staleReadsUnavailable=perception.getElementById(mark.id)===undefined&&perception.getAllElements().length===0;
  const negative=blocked&&events.length===0&&staleReadsUnavailable&&manager.getAgentScopeRevision()>before;
  // Explicit reobservation must restore a usable reference in the same scope.
  marks=await observe();mark=marks.find(m=>mode==='profile-type'||mode==='profile-key'?m.ariaLabel==='Public edit':mode==='profile-select'?m.ariaLabel==='Public select':m.text==='Public target');assert(mark);await agent.execute(command(mark));
  const freshEvents=await win.webContents.executeJavaScript('events');const decoy=await win.webContents.executeJavaScript('document.getElementById("decoy").value');
  report.cases.push({mode,passed:negative&&freshEvents.length>events.length&&decoy==='Untouched',blocked,oldEvents:events,staleReadsUnavailable,freshAccepted:freshEvents.length>events.length,decoyUnchanged:decoy==='Untouched',injected,error});
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});for(const w of [win,other])if(w&&!w.isDestroyed())w.destroy();report.closedNativeSurfaces=[win,other].every(w=>!w||w.isDestroyed());
 try{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failed:report.cases.filter(c=>!c.passed).map(c=>c.mode),error:report.error}));app.exit(process.exitCode||0);
}})();
