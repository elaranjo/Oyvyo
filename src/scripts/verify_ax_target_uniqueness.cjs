const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager'),{ActionAgent}=require('../../dist/agents/action_agent'),{HumanInteraction}=require('../../dist/ai/human_interaction');
assert(process.env.OYVYO_AX_UNIQUENESS_DIR);const out=path.resolve(process.env.OYVYO_AX_UNIQUENESS_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),modules=['agents/action_agent','core/browser_manager','ai/accessibility_tree','ai/actionability','ai/cdp_input','ai/human_interaction'];
const report={schemaVersion:1,passed:false,actualChromiumAxAndInput:true,models:false,rust:false,chatUi:false,acceptance:'not-attested',cases:[],frozenSha256:Object.fromEntries([__filename,...modules.flatMap(m=>['src/'+m+'.ts','dist/'+m+'.js'])].map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-ax-uniqueness-'));app.setPath('userData',temp);app.on('window-all-closed',()=>{});let win,manager;
(async()=>{try{
 await app.whenReady();win=new BrowserWindow({show:true,width:640,height:440,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});
 const human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:e=>manager.evaluateAgent(e)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},browserManager:manager,humanInteraction:human});
 for(const mode of ['unique','ambiguous','missing']){
  const targets=mode==='missing'?'':`<button id="target" style="left:180px">Public choice</button>${mode==='ambiguous'?'<button id="duplicate" style="left:360px">Public choice</button>':''}`;
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><style>button{position:absolute;top:20px;width:150px;height:50px}</style><button id="decoy" style="left:20px">Other</button>'+targets+'<script>window.clicks=[];document.addEventListener("click",e=>clicks.push(e.target.id));</script>'));
  if(!manager.getClient())assert(await manager.attachToWebContents(win.webContents,'ax-uniqueness'));
  const send=win.webContents.debugger.sendCommand.bind(win.webContents.debugger);let presses=0,error;
  win.webContents.debugger.sendCommand=async(method,args)=>{if(method==='Input.dispatchMouseEvent'&&args.type==='mousePressed')presses++;return send(method,args);};
  try{await agent.execute({type:'click',data:{role:'button',name:'Public choice',x:40,y:40}});}catch(e){error=e.message;}finally{win.webContents.debugger.sendCommand=send;}
  const clicks=await win.webContents.executeJavaScript('clicks');
  const passed=mode==='unique'?presses===1&&clicks.length===1&&clicks[0]==='target':presses===0&&clicks.length===0&&/AX target missing or ambiguous/.test(error||'');
  report.cases.push({mode,passed,presses,clicks,error,coordinateFallbackWouldHitDecoy:true});
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();report.closedNativeSurfaces=!win||win.isDestroyed();
 try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));app.exit(process.exitCode||0);
}})();
