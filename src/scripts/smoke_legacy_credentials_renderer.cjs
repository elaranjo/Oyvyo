/* React bundle in real isolated Chromium; the settings IPC and secure store are fixtures. */
const { app, BrowserWindow, session } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-legacy-renderer-'));
app.setPath('userData', temp);
app.on('window-all-closed', () => {});
const bundle = fs.readFileSync(path.resolve('dist/ui/bundle.js'));
const scenarios = {
  same: { legacy: 'SYNTHETIC_SAME', protected: 'SYNTHETIC_SAME', fields: ['openaiApiKey'], expected: null },
  different: { legacy: 'SYNTHETIC_OLD', protected: 'SYNTHETIC_NEW', fields: ['openaiApiKey'], expected: 'SYNTHETIC_OLD' },
  unverified: { legacy: 'SYNTHETIC_UNVERIFIED', protected: 'SYNTHETIC_UNVERIFIED', fields: [], expected: 'SYNTHETIC_UNVERIFIED' },
  migrate: { legacy: 'SYNTHETIC_MIGRATE', fields: [], expected: null, migration: 'success' },
  failed: { legacy: 'SYNTHETIC_FAILED', fields: [], expected: 'SYNTHETIC_FAILED', migration: 'failure' },
  loading: { legacy: 'SYNTHETIC_LOADING', protected: 'SYNTHETIC_LOADING', fields: ['openaiApiKey'], expected: null, delayed: true },
  retry: { legacy: 'SYNTHETIC_RETRY', protected: 'SYNTHETIC_RETRY', fields: ['openaiApiKey'], expected: null, retry: true },
  timeout: { legacy: 'SYNTHETIC_TIMEOUT', protected: 'SYNTHETIC_TIMEOUT', fields: ['openaiApiKey'], expected: null, timeout: true },
};
const server = http.createServer((req, res) => {
  if (req.url === '/bundle.js') { res.setHeader('content-type', 'text/javascript'); res.end(bundle); return; }
  const item = scenarios[req.url.slice(1)];
  if (!item) { res.writeHead(404); res.end(); return; }
  const fixture = JSON.stringify(item).replace(/</g, '\\u003c');
  res.setHeader('content-type', 'text/html');
  res.end(`<!doctype html><html><body><div id="abytu-root"></div><script>
    const fixture=${fixture};
    localStorage.setItem('abytu-browser-settings',JSON.stringify({openaiApiKey:fixture.legacy}));
    const settings={provider:'openai',ollamaUrl:'http://localhost:11434',models:{controller:'fixture',perception:'fixture',action:'fixture',planning:'fixture'},simulateHuman:true,aiControlEnabled:false,openaiApiKey:fixture.protected,language:'en',theme:'light'};
    window.migrationCalled=false;window.settingsReads=0;window.settingsWrites=0;window.staleSettingsReleases=[];
    window.electronBrowser=new Proxy({getSettings:async()=>{const number=++window.settingsReads;if(fixture.delayed)await new Promise(resolve=>{window.releaseSettings=resolve});if(fixture.timeout&&number<=2)await new Promise(resolve=>window.staleSettingsReleases.push(resolve));if(fixture.retry&&number<=2)return {success:false};return {success:true,settings,verifiedCredentialFields:fixture.fields}},updateSettings:async value=>{window.settingsWrites++;window.lastSavedOpenAI=value.openaiApiKey;return {success:true}},migrateLegacyCredentials:async value=>{window.migrationCalled=true;if(value.openaiApiKey!==fixture.legacy)throw Error('wrong candidate');return fixture.migration==='success'?{success:true,migrated:['openaiApiKey']}:{success:false};},getTabList:async()=>({tabs:[],activeTabId:null})},{get:(target,key)=>key in target?target[key]:String(key).startsWith('on')?()=>()=>{}:async()=>({success:false})});
  </script><script type="module" src="/bundle.js"></script></body></html>`);
});
(async()=>{let windows=[];try{
  await app.whenReady(); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const observed={};
  for(const [name,fixture] of Object.entries(scenarios)) {
    const partition=`legacy-fixture-${name}`; const isolated=session.fromPartition(partition);
    const win=new BrowserWindow({show:false,webPreferences:{session:isolated,contextIsolation:true,nodeIntegration:false,sandbox:true}}); windows.push(win);
    await win.loadURL(`http://127.0.0.1:${server.address().port}/${name}`);
    if(fixture.delayed || fixture.retry || fixture.timeout) {
      const deadline=Date.now()+(fixture.timeout?12000:5000);
      while(!await win.webContents.executeJavaScript("Boolean(document.querySelector('button[title^=\"Perfis & Configurações\"]'))")){assert(Date.now()<deadline);await new Promise(r=>setTimeout(r,20));}
      await win.webContents.executeJavaScript("document.querySelector('button[title^=\"Perfis & Configurações\"]').click()");
      await win.webContents.executeJavaScript("document.querySelector('.settings-nav-item').click()");
      const targetRole=fixture.retry||fixture.timeout?'alert':'status';
      while(!await win.webContents.executeJavaScript(`Boolean(document.querySelector('.settings-content-pane [role="${targetRole}"]'))`)){assert(Date.now()<deadline);await new Promise(r=>setTimeout(r,20));}
      assert.equal(await win.webContents.executeJavaScript("document.querySelectorAll('.settings-content-pane input, .settings-content-pane select').length"),0);
      assert.equal(await win.webContents.executeJavaScript('window.settingsWrites'),0);
      if(fixture.delayed)await win.webContents.executeJavaScript('window.releaseSettings()');
      else await win.webContents.executeJavaScript("document.querySelector('.settings-content-pane [role=alert] button').click()");
    }
    const deadline=Date.now()+5000; let state;
    do { state=await win.webContents.executeJavaScript("(()=>{const raw=localStorage.getItem('abytu-browser-settings');const s=JSON.parse(raw||'{}');return {rendered:!!document.querySelector('#abytu-root > *'),value:s.openaiApiKey??null,publicStored:!!s.models,migrationCalled:window.migrationCalled}})()"); if(state.rendered&&state.publicStored&&(!fixture.migration||state.migrationCalled)&&state.value===fixture.expected) break; await new Promise(r=>setTimeout(r,50)); } while(Date.now()<deadline);
    assert.equal(state.rendered,true,`${name}: React did not render`); assert.equal(state.publicStored,true,`${name}: settings were not synchronized`);
    if(fixture.migration)assert.equal(state.migrationCalled,true,`${name}: migration was not requested`);
    assert.equal(state.value,fixture.expected,`${name}: wrong legacy value`);
    if(fixture.delayed || fixture.retry || fixture.timeout) {
      const deadline=Date.now()+5000, input='input[placeholder="sk-..."]';
      while(!await win.webContents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(input)}))`)){if(Date.now()>=deadline){const diagnostic=await win.webContents.executeJavaScript("({status:document.querySelector('.settings-content-pane [role=status]')?.textContent,alert:document.querySelector('.settings-content-pane [role=alert]')?.textContent,badge:document.querySelector('.settings-content-pane .status-badge')?.textContent,inputs:document.querySelectorAll('.settings-content-pane input').length,reads:window.settingsReads})");throw Error(`Synthetic settings input unavailable: ${JSON.stringify(diagnostic)}`)}await new Promise(r=>setTimeout(r,20));}
      assert.equal(await win.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(input)}).value`),fixture.protected);
      await win.webContents.executeJavaScript(`(()=>{const input=document.querySelector(${JSON.stringify(input)});input.focus();input.select()})()`);
      await win.webContents.insertText('SYNTHETIC_NEW_TYPED');
      while(!await win.webContents.executeJavaScript("window.lastSavedOpenAI==='SYNTHETIC_NEW_TYPED'")){assert(Date.now()<deadline);await new Promise(r=>setTimeout(r,20));}
      assert.equal(await win.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(input)}).value`),'SYNTHETIC_NEW_TYPED');
      if(fixture.timeout){
        const writes=await win.webContents.executeJavaScript('window.settingsWrites');
        await win.webContents.executeJavaScript('window.staleSettingsReleases.forEach(resolve=>resolve())');
        await new Promise(resolve=>setTimeout(resolve,150));
        assert.equal(await win.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(input)}).value`),'SYNTHETIC_NEW_TYPED');
        assert.equal(await win.webContents.executeJavaScript('window.settingsWrites'),writes);
      }
    }
    observed[name]={rendered:true,legacyPreserved:state.value!==null,...(fixture.delayed||fixture.retry||fixture.timeout?{editingBlockedUntilHydrated:true,failedReadRetry:!!fixture.retry,timedOutReadRetry:!!fixture.timeout}:{})};
    win.destroy(); await isolated.clearStorageData();
  }
  const report={passed:true,actualElectronChromium:true,actualReactBundle:true,syntheticValuesOnly:true,settingsIpcAndSecureStore:'fixtures',realKeychain:false,packagedApp:false,scenarios:observed,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),bundleSha256:crypto.createHash('sha256').update(bundle).digest('hex')};
  if(process.env.OYVYO_LEGACY_RENDERER_REPORT)fs.writeFileSync(process.env.OYVYO_LEGACY_RENDERER_REPORT,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}catch(error){console.error(error);process.exitCode=1;}finally{for(const win of windows)if(!win.isDestroyed())win.destroy();await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});app.exit(process.exitCode||0);}})();
