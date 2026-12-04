/* Fresh Electron process over a synthetic isolated profile; no OS keychain access. */
require('ts-node/register/transpile-only');
const {app,safeStorage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.argv[2];
assert.ok(root&&path.isAbsolute(root)&&path.basename(root).startsWith('oyvyo-legacy-ipc-'));
app.setPath('userData',root);app.on('window-all-closed',()=>{});
(async()=>{let code=0;try{
 await app.whenReady();
 let keychainChecks=0;
 Object.defineProperty(safeStorage,'isAsyncEncryptionAvailable',{value:async()=>{keychainChecks++;throw new Error('Unexpected keychain access');},configurable:true});
 const {loadApiKeys,migrateLegacyApiKeys,getSettingsCache}=require('../main/settings');
 const file=path.join(root,'api-keys.json'),before=fs.readFileSync(file,'utf8');
 assert.equal(await loadApiKeys(),true); assert.equal(getSettingsCache().openaiApiKey,undefined);
 assert.deepEqual(await migrateLegacyApiKeys({openaiApiKey:'SYNTHETIC_STALE_LEGACY'},()=>true),[]);
 assert.equal(fs.readFileSync(file,'utf8'),before);assert.equal(keychainChecks,0);
 console.log(JSON.stringify({passed:true,freshProcess:true,clearedKeyNotRestored:true,keychainChecks}));
}catch(error){code=1;console.error(error);}finally{app.exit(code);}})();
