/* Synthetic Chromium observation and source-host privacy projection; no model. */
require('ts-node/register/transpile-only');
const {app,BrowserWindow}=require('electron');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../core/browser_manager');
const {TASK_OBSERVATION}=require('../core/browser_task_runtime');
const {sanitizeAgentObservation}=require('../security/agent_context_privacy');
const oneCharacter = process.env.OYVYO_ONE_CHARACTER_FIXTURE === '1';
const manyEchoes = process.env.OYVYO_MANY_PRIVATE_ECHOES === '1';
assert(!manyEchoes || oneCharacter);
const secret = oneCharacter ? 'Q' : '123';
const echoes = oneCharacter ? ['xQy','xUQy','x51y'] : ['x123y','xMTIzy','x313233y'];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-short-echo-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
let server,window,manager;
(async()=>{let code=0;try{
 await app.whenReady();server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html;charset=utf-8');res.end(`<title>Public</title><p>Echo ${echoes.join(' and ')} ${manyEchoes ? secret.repeat(50_000) : ''}</p><input name="cvv" value="${secret}">`);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));window=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await window.loadURL(`http://127.0.0.1:${server.address().port}/`);manager=new BrowserManager();assert(await manager.attachToWebContents(window.webContents,'fixture-tab'));
 const raw=await manager.evaluateAgent(TASK_OBSERVATION);assert(raw.text.includes(echoes[0]));assert(raw.fields.some(field=>field.name==='cvv'&&field.value===secret));
 const projected=sanitizeAgentObservation(raw);for(const value of echoes)assert.equal(projected.text.includes(value),false);assert.equal(projected.privacy.imageBlocked,true);
 if(manyEchoes)assert.equal(projected.text,'[redacted]');
 const files=[__filename,'src/security/agent_context_privacy.ts','src/core/browser_task_runtime.ts'];const report={passed:true,actualChromiumObservation:true,syntheticValuesOnly:true,noProvider:true,actualChat:false,modelInference:false,oneCharacter,manyEchoes,rawFieldAndEchoObserved:true,shortEchoRepresentationsRemoved:true,imageBlocked:true,sha256:Object.fromEntries(files.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))};
 if(process.env.OYVYO_SHORT_ECHO_REPORT)fs.writeFileSync(process.env.OYVYO_SHORT_ECHO_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){code=1;console.error(error);}finally{await manager?.disconnect().catch(()=>{});if(window&&!window.isDestroyed())window.destroy();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});app.exit(code);}})();
