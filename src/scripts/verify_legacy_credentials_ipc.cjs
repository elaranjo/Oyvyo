/* Isolated Electron + actual React/preload/main IPC/settings; safeStorage is synthetic. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, safeStorage } = require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-legacy-ipc-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
const {windowContextRegistry:registry}=require('../profiles/window_context_registry');
const {registerIpcHandlers}=require('../main/ipc');
const {configureAgentDataPolicies}=require('../security/agent_data_policy');
const key=crypto.randomBytes(32), synthetic='SYNTHETIC_LEGACY_IPC_72815';
const bundle=fs.readFileSync(path.resolve('dist/ui/bundle.js'));
const server=http.createServer((req,res)=>{
  if(req.url==='/bundle.js'){res.setHeader('content-type','text/javascript');res.end(bundle);return;}
  res.setHeader('content-type','text/html');
  res.end(req.url==='/seed'?'<title>Seed</title>':'<!doctype html><div id="abytu-root"></div><script type="module" src="/bundle.js"></script>');
});
let win,untrusted,holdEncryption,enteredEncryption=false;
(async()=>{let code=0;try{
  await app.whenReady();
  Object.defineProperty(safeStorage,'isAsyncEncryptionAvailable',{value:async()=>true,configurable:true});
  Object.defineProperty(safeStorage,'encryptStringAsync',{value:async value=>{if(holdEncryption){enteredEncryption=true;await new Promise(resolve=>{holdEncryption=resolve;});}const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv),encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);},configurable:true});
  Object.defineProperty(safeStorage,'decryptStringAsync',{value:async data=>{const decipher=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12));decipher.setAuthTag(data.subarray(12,28));return {result:Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'),shouldReEncrypt:false};},configurable:true});
  configureAgentDataPolicies({openStore:async()=>({read:async()=>({allowRemoteScreenshots:false}),write:async()=>{}})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
  const partition='persist:legacy-ipc-fixture',context={id:'legacy-ipc',partition,name:'Fixture',status:'active',isDefault:false};
  win=new BrowserWindow({show:false,webPreferences:{preload:path.resolve('dist/preload.js'),contextIsolation:true,sandbox:true,nodeIntegration:false,partition}});
  registry.bindWindow(win,context);assert(registry.activateWindow(win));registerIpcHandlers({getMainWindow:()=>win,getExtensions:()=>null});
  await win.loadURL(`${base}/seed`);
  await win.webContents.executeJavaScript(`localStorage.setItem('abytu-browser-settings',JSON.stringify({openaiApiKey:${JSON.stringify(synthetic)}}))`);
  await win.loadURL(`${base}/app`);
  const file=path.join(root,'api-keys.json'),deadline=Date.now()+10000;let state;
  do {state=await win.webContents.executeJavaScript("(()=>{const v=JSON.parse(localStorage.getItem('abytu-browser-settings')||'{}');return {hasLegacy:!!v.openaiApiKey,hasModels:!!v.models}})()");if(!state.hasLegacy&&state.hasModels&&fs.existsSync(file))break;await new Promise(r=>setTimeout(r,30));}while(Date.now()<deadline);
  assert.equal(state.hasLegacy,false);assert.equal(state.hasModels,true);assert(fs.existsSync(file));
  const disk=fs.readFileSync(file,'utf8'),ciphertext=JSON.parse(disk).openaiApiKey;
  assert.equal(disk.includes(synthetic),false);assert.equal((await safeStorage.decryptStringAsync(Buffer.from(ciphertext,'base64'))).result,synthetic);
  const retrieved=await win.webContents.executeJavaScript('window.electronBrowser.getSettings()');
  assert.equal(retrieved.settings.openaiApiKey,synthetic);assert(retrieved.verifiedCredentialFields.includes('openaiApiKey'));
  const collision=`${file}.${process.pid}.tmp`;fs.mkdirSync(collision);
  try {const failed=await win.webContents.executeJavaScript("window.electronBrowser.migrateLegacyCredentials({geminiApiKey:'SYNTHETIC_FAILURE'})");assert.deepEqual(failed,{success:false,error:'CREDENTIAL_STORAGE_UNAVAILABLE'});assert.equal(fs.readFileSync(file,'utf8'),disk);}finally{fs.rmSync(collision,{recursive:true,force:true});}
  const invalid=await win.webContents.executeJavaScript("window.electronBrowser.migrateLegacyCredentials({unexpected:'SYNTHETIC'})");assert.deepEqual(invalid,{success:false,error:'INVALID_ARGUMENT'});
  const oldLegacy = 'SYNTHETIC_STALE_LEGACY';
  await win.webContents.executeJavaScript(`(()=>{const settings=JSON.parse(localStorage.getItem('abytu-browser-settings'));settings.openaiApiKey=${JSON.stringify(oldLegacy)};localStorage.setItem('abytu-browser-settings',JSON.stringify(settings));document.querySelector('button[title^="Perfis & Configurações"]').click();document.querySelector('.settings-nav-item').click();})()`);
  const uiDeadline=Date.now()+7000;
  while(!await win.webContents.executeJavaScript("Boolean([...document.querySelectorAll('.segmented-btn')].find(button=>button.textContent.trim()==='OpenAI'))")){assert(Date.now()<uiDeadline);await new Promise(resolve=>setTimeout(resolve,20));}
  await win.webContents.executeJavaScript("[...document.querySelectorAll('.segmented-btn')].find(button=>button.textContent.trim()==='OpenAI').click()");
  while(!await win.webContents.executeJavaScript("Boolean(document.querySelector('#openai-api-key'))")){assert(Date.now()<uiDeadline);await new Promise(resolve=>setTimeout(resolve,20));}
  while((await win.webContents.executeJavaScript('window.electronBrowser.getSettings()')).settings.provider!=='openai'){assert(Date.now()<uiDeadline);await new Promise(resolve=>setTimeout(resolve,20));}
  assert.equal(await win.webContents.executeJavaScript("document.querySelector('#openai-api-key').value"),synthetic);
  await win.webContents.executeJavaScript("(()=>{const input=document.querySelector('#openai-api-key');input.focus();input.select()})()");
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Backspace'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Backspace'});
  while(true){const stored=JSON.parse(fs.readFileSync(file,'utf8'));const legacy=await win.webContents.executeJavaScript("JSON.parse(localStorage.getItem('abytu-browser-settings')||'{}').openaiApiKey??null");if(stored.clearedApiKeys?.includes('openaiApiKey')&&!stored.openaiApiKey&&legacy===null)break;assert(Date.now()<uiDeadline);await new Promise(resolve=>setTimeout(resolve,30));}
  assert.equal((await win.webContents.executeJavaScript('window.electronBrowser.getSettings()')).settings.openaiApiKey,undefined);
  const blockedRestore=await win.webContents.executeJavaScript(`window.electronBrowser.migrateLegacyCredentials({openaiApiKey:${JSON.stringify(oldLegacy)}})`);
  assert.deepEqual(blockedRestore,{success:true,migrated:[]});
  const clearedDisk=fs.readFileSync(file,'utf8');
  const restart=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.resolve('src/scripts/verify_cleared_credential_restart.cjs'),root],{stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';child.stdout.on('data',chunk=>{stdout+=String(chunk)});child.stderr.on('data',chunk=>{stderr+=String(chunk)});
    const timer=setTimeout(()=>{child.kill('SIGTERM');reject(new Error('Synthetic restart timed out'));},15000);
    child.once('error',error=>{clearTimeout(timer);reject(error)});
    child.once('exit',code=>{clearTimeout(timer);if(code!==0)return reject(new Error(`Synthetic restart failed: ${stderr.slice(0,300)}`));try{resolve(JSON.parse(stdout.trim()))}catch{reject(new Error('Invalid synthetic restart result'))}});
  });
  assert.deepEqual(restart,{passed:true,freshProcess:true,clearedKeyNotRestored:true,keychainChecks:0});assert.equal(fs.readFileSync(file,'utf8'),clearedDisk);
  holdEncryption=true;
  const pending=win.webContents.executeJavaScript("window.electronBrowser.migrateLegacyCredentials({geminiApiKey:'SYNTHETIC_REVOKED'})");
  const waitUntil=Date.now()+5000;while(!enteredEncryption){assert(Date.now()<waitUntil);await new Promise(resolve=>setTimeout(resolve,10));}
  registry.unbindWindow(win);holdEncryption();
  assert.deepEqual(await pending,{success:false,error:'UNAUTHORIZED_CONTEXT'});assert.equal(fs.readFileSync(file,'utf8'),clearedDisk);
  untrusted=new BrowserWindow({show:false,webPreferences:{preload:path.resolve('dist/preload.js'),contextIsolation:true,sandbox:true,nodeIntegration:false}});await untrusted.loadURL('data:text/html,<title>Untrusted</title>');
  const rejected=await untrusted.webContents.executeJavaScript("window.electronBrowser.migrateLegacyCredentials({geminiApiKey:'SYNTHETIC'})");assert.deepEqual(rejected,{success:false,error:'UNAUTHORIZED_CONTEXT'});
  const files=[__filename,'src/scripts/verify_cleared_credential_restart.cjs','src/main/settings.ts','src/main/ipc.ts','src/ui/App.tsx','src/ui/settings_storage.ts','dist/ui/bundle.js','dist/preload.js'];
  const report={passed:true,actualElectronReactPreloadMainIpc:true,isolatedProfile:true,syntheticValuesOnly:true,safeStorage:'in-memory AES fixture',realKeychain:false,packagedApp:false,legacyMigratedAndRemoved:true,encryptedFileRoundTrip:true,explicitClearRemovedProtectedAndLegacyCopies:true,clearedKeyDidNotRemigrate:true,freshProcessDidNotRestoreClearedKey:true,failedWritePreservedFile:true,invalidPayloadRejected:true,revokedSenderCannotWrite:true,unregisteredSenderRejected:true,sha256:Object.fromEntries(files.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))};
  if(process.env.OYVYO_LEGACY_IPC_REPORT)fs.writeFileSync(process.env.OYVYO_LEGACY_IPC_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){code=1;console.error(error);}finally{for(const w of [win,untrusted])if(w&&!w.isDestroyed())w.destroy();registry.clear();await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});app.exit(code);}})();
