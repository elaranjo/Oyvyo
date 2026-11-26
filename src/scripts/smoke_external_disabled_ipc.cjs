/* Electron preload and trusted IPC smoke with synthetic profiles and no model inference. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-disabled-ipc-')); app.setPath('userData', root);
app.on('window-all-closed', () => {});
const { windowContextRegistry: registry } = require('../../dist/profiles/window_context_registry');
const { registerIpcHandlers } = require('../../dist/main/ipc');
const { settingsCache } = require('../../dist/main/settings');
let window, foreign;
(async () => {
  let code = 0; const called = [];
  try {
    await app.whenReady();
    const partition = 'persist:disabled-fixture';
    const create = async () => { const w = new BrowserWindow({show:false,webPreferences:{preload:path.resolve('dist/preload.js'),contextIsolation:true,sandbox:true,nodeIntegration:false,partition}}); await w.loadURL('data:text/html,<title>IPC fixture</title>'); return w; };
    window = await create(); foreign = await create();
    const context = { id:'disabled-fixture', partition, name:'Fixture', status:'active', isDefault:false };
    registry.bindWindow(window, context); assert.equal(registry.activateWindow(window), true);
    const forbidden = name => () => { called.push(name); throw new Error('disabled model operation invoked'); };
    const extensions = { embeddedModels: { listModels:forbidden('list'),getVerifiedModelStatus:forbidden('status'),downloadModel:forbidden('download'),setChatOpen:()=>{} }, layaDecisionClient: { prepare:forbidden('laya-prepare'), lifecycle:'unavailable' } };
    settingsCache.provider = 'ollama';
    registerIpcHandlers({ getMainWindow: () => window, getExtensions: () => extensions });
    const js = `Promise.all([
      window.electronBrowser.getEmbeddedModelStatus('qwen2.5-0.5b'),
      window.electronBrowser.downloadEmbeddedModel('qwen2.5-0.5b'),
      window.electronBrowser.downloadEmbeddedModel('showui-2b'),
      window.electronBrowser.prepareLaya(),
      window.electronBrowser.listProviderModels('embedded'),
      window.electronBrowser.updateSettings(${JSON.stringify({...settingsCache,provider:'embedded',useEmbeddedModels:true})})
    ])`;
    const results = await window.webContents.executeJavaScript(js);
    assert.equal(results[0].available, false); assert.equal(results[0].error, 'EMBEDDED_MODELS_DISABLED');
    assert.equal(results[1].error, 'EMBEDDED_MODELS_DISABLED'); assert.equal(results[2].error, 'EMBEDDED_MODELS_DISABLED');
    assert.equal(results[3].error, 'Laya is disabled'); assert.equal(results[4].success, false); assert.equal(results[5].error, 'EMBEDDED_MODELS_DISABLED');
    const denied = await foreign.webContents.executeJavaScript("window.electronBrowser.downloadEmbeddedModel('showui-2b')");
    assert.equal(denied.error, 'UNAUTHORIZED_CONTEXT'); assert.deepEqual(called, []); assert.equal(settingsCache.provider,'ollama');
    console.log(JSON.stringify({passed:true,realElectronPreloadAndTrustedIpc:true,syntheticProfiles:true,selectedProviderUnchanged:true,embeddedCalls:called.length,checks:results.length+1}));
  } catch(error) { code=1; console.error(error.stack || String(error)); }
  finally { for (const w of [foreign,window]) if(w && !w.isDestroyed()) w.destroy(); registry.clear(); fs.rmSync(root,{recursive:true,force:true}); app.exit(code); }
})().catch(error => { console.error(error); app.exit(1); });
