/* Production host chat, physical Electron scope, EmbeddedModels/SDK/Rust/Qwen.
 * Shell/tab registration and intent classification are explicit fixtures.
 * Readiness observer returns the original promise; no reply/load barrier. */
const {app,BrowserWindow,WebContentsView}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const output=path.resolve(process.env.OYVYO_READINESS_REPORT_DIR||'docs/evidence/complete-agent-architecture/shared-model-readiness');fs.mkdirSync(output,{recursive:true});assert.ok(!fs.existsSync(path.join(output,'frozen-before-run.json')),'Use a fresh report directory');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-ready-chat-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));assert.ok(['darwin','linux'].includes(process.platform));
const {EmbeddedModels}=require('../../dist/ai/embedded_models');const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {registerChatRuntime,handleChatInput}=require('../../dist/main/chat');const {agentShutdownBarrier}=require('../../dist/main/agent_shutdown_barrier');
const {registerTabsRuntime,getBrowserTabs}=require('../../dist/main/tabs');const {windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');const {settingsCache}=require('../../dist/main/settings');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const report={schemaVersion:1,createdAt:new Date().toISOString(),acceptance:'not-attested',scriptSha256:hash(__filename),candidateSha256:hash(binary),compiledSha256:Object.fromEntries(['dist/ai/embedded_models.js','dist/main/chat.js','dist/core/rust_sidecar_client.js'].map(f=>[f,hash(f)])),
 actualProductionChatElectronScopeAndQwen:true,intentAndShellRegistrationFixture:true,noReplyOrLoadBarrier:true,noRenderedProductUiOrQualityClaim:true,
 criteria:['shared startup: cancelled chat settles and unpins while another caller and actual worker remain','remaining caller gets ready and Qwen infers without reload','last chat caller cancellation waits for worker exit before scoped teardown','no cancelled chat output or false readiness'],emergencyCleanup:0};
fs.writeFileSync(path.join(output,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');const save=()=>fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};
async function bound(pending,ms,label){let timer;try{return await Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`${label} exceeded harness bound`)),ms);})]);}finally{clearTimeout(timer);}}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
let client,embedded,owner,view,native,extensions;const operations=[],workers=new Map();let readinessSeen;
function children(){const found=[];for(const line of execFileSync('ps',['-axo','pid=,ppid=,comm='],{encoding:'utf8'}).split('\n')){const m=line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);if(m&&Number(m[2])===native.pid&&path.basename(m[3])==='llama-server'){const pid=Number(m[1]);found.push(pid);if(!workers.has(pid))workers.set(pid,{pid,command:m[3],birth:execFileSync('ps',['-p',String(pid),'-o','lstart='],{encoding:'utf8'}).trim()});}}return found;}
async function born(settled){const until=Date.now()+120000;while(Date.now()<until){assert.equal(settled(),false,'Startup completed before worker observation');const pids=children();if(pids.length){assert.equal(pids.length,1);return pids[0];}await new Promise(r=>setTimeout(r,10));}throw new Error('No actual cold worker observed');}
(async()=>{let exit=0;try{
 await app.whenReady();const profile={id:'shared-ready',partition:'persist:shared-ready',status:'active',name:'Public fixture'};
 owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});await owner.loadURL('data:text/html,<title>Public chat shell</title>');
 view=new WebContentsView({webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});owner.contentView.addChildView(view);view.setBounds({x:0,y:0,width:800,height:600});await view.webContents.loadURL('data:text/html,<title>Public page</title>Public page');
 registry.bindWindow(owner,profile);registry.bindWebContents(view.webContents,profile);assert.ok(registry.activateWindow(owner,profile));const tabId='shared-ready-tab',windowId=`window-${owner.id}`;
 registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,isBusy:()=>Boolean(extensions?.isBusy)});
 const tab={id:tabId,profileId:profile.id,partition:profile.partition,windowId,view,url:'data:text/html,public',title:'Public fixture',messages:[]};getBrowserTabs().set(tabId,tab);
 client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});const request=client.request.bind(client);client.request=(...args)=>{operations.push(args[0]);return request(...args);};assert.equal((await client.start()).state,'ready');native=client.child;
 embedded=new EmbeddedModels({getSidecar:()=>client});const ensureReady=embedded.ensureReady.bind(embedded);embedded.ensureReady=options=>{const promise=ensureReady(options);if(options?.signal)readinessSeen?.resolve();return promise;};
 extensions={embeddedModels:embedded,isBusy:false,aiControl:{getMode:()=> 'USER'},actionAgent:{visualPerception:{unmarkElements:async()=>{}},scheduleCursorDismissal:()=>{}}};
 const routeClient=new Proxy(client,{get(target,key){if(key==='classifyInstruction')return async()=> 'direct_chat';const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
 registerChatRuntime({getExtensions:()=>extensions,getSidecar:()=>routeClient,appendSessionLog:()=>{}});settingsCache.provider='embedded';
 readinessSeen=deferred();const firstChat=handleChatInput('Oi',tabId);await bound(readinessSeen.promise,15000,'First production chat readiness');
 let bootSettled=false;const boot=embedded.initialize().then(value=>{bootSettled=true;return value;});const pid=await born(()=>bootSettled);const start=operations.length;let teardown=false;
 const drain=agentShutdownBarrier.runAfterScopeDrain({profileId:profile.id,partition:profile.partition},async()=>{teardown=true;assert.equal(extensions.isBusy,false);assert.equal(alive(pid),true);assert.equal(bootSettled,false);});
 assert.equal((await bound(firstChat,5000,'Shared readiness chat cancellation')).success,false);await bound(drain,5000,'Shared readiness scoped drain');assert.equal(teardown,true);assert.equal(operations.slice(start).includes('cancel'),false);
 assert.equal(await bound(boot,120000,'Remaining readiness owner'),true);assert.equal(operations.filter(op=>op==='model_load').length,1);
 const response=await embedded.chat({messages:[{role:'user',content:'Return exactly {"ready":true}.'}],format:'json',schema:{type:'object',properties:{ready:{type:'boolean',const:true}},required:['ready'],additionalProperties:false},options:{max_tokens:32,temperature:0}});assert.equal(JSON.parse(response.response).ready,true);
 assert.equal(tab.messages.at(-1).success,false);report.shared={actualWorkerBeforeCancellation:true,cancelledChatSettledBeforeRemainingStartup:true,otherCallerAndWorkerPreserved:true,oneNativeLoad:true,remainingOwnerRealInference:true,noCancelledChatOutput:true};
 await embedded.unload(true);assert.deepEqual(children(),[]);
 readinessSeen=deferred();let chatSettled=false;const last=handleChatInput('Oi novamente',tabId).then(value=>{chatSettled=true;return value;});await bound(readinessSeen.promise,15000,'Last production chat readiness');const lastPid=await born(()=>chatSettled);let lastTeardown=false;
 const lastDrain=agentShutdownBarrier.runAfterScopeDrain({profileId:profile.id,partition:profile.partition},async()=>{lastTeardown=true;assert.equal(alive(lastPid),false);assert.equal(extensions.isBusy,false);assert.equal(embedded.isReady,false);});
 assert.equal((await bound(last,5000,'Last readiness chat cancellation')).success,false);await bound(lastDrain,5000,'Last readiness scoped drain');assert.equal(lastTeardown,true);assert.equal(alive(lastPid),false);assert.equal(tab.messages.at(-1).success,false);
 report.last={actualWorkerBeforeCancellation:true,cancelledChatFalse:true,workerAbsentBeforeScopedTeardown:true,readinessFalse:true,noCancelledChatOutput:true};report.operations=operations;await embedded.unload(true);await client.stop(5000);report.completed=true;report.passed=true;save();console.log(JSON.stringify(report));
}catch(error){exit=1;report.passed=false;report.error=String(error.stack||error);save();console.error(error.message);}
finally{await embedded?.unload(true).catch(()=>{});await client?.stop(5000).catch(()=>{});for(const worker of workers.values())if(alive(worker.pid)){try{const birth=execFileSync('ps',['-p',String(worker.pid),'-o','lstart='],{encoding:'utf8'}).trim();const command=execFileSync('ps',['-p',String(worker.pid),'-o','comm='],{encoding:'utf8'}).trim();if(birth===worker.birth&&command===worker.command){process.kill(worker.pid,'SIGKILL');report.emergencyCleanup++;report.passed=false;}}catch{}}if(owner&&!owner.isDestroyed())owner.destroy();save();fs.rmSync(root,{recursive:true,force:true});app.exit(exit);}
})();
