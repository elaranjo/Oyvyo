/* React/Chromium with synthetic preload API; tests stale catalog replies across sidecar restart. */
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{buildSync}=require('esbuild');
const output=process.env.OYVYO_RECOVERY_STATUS_REPORT;assert(output&&!fs.existsSync(output));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-status-'));app.setPath('userData',root);let window;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(check){for(let i=0;i<100;i++){if(await check())return;await delay(20);}throw new Error('Fixture observation timed out');}
(async()=>{try{await app.whenReady();
 const bundle=path.join(root,'bundle.js');buildSync({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{OperationalRecovery}from'./OperationalRecovery';import{I18nProvider}from'./i18n';createRoot(document.getElementById('root')).render(<I18nProvider locale="en"><OperationalRecovery profileKey="p:persist:profile-p" busy={false}/></I18nProvider>);`,resolveDir:path.resolve('src/ui'),sourcefile:'fixture.tsx',loader:'tsx'},bundle:true,platform:'browser',outfile:bundle});
 window=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false}});await window.loadURL('data:text/html,<div id="root"></div>');
 window.webContents.on('console-message',(_event,_level,message)=>console.error('renderer:',message));const run=js=>window.webContents.executeJavaScript(js);
 await run(`window.calls=[];window.pending=[];window.events=[];window.electronBrowser={listOperationalRecoveryTasks:()=>{window.calls.push('list');return new Promise(resolve=>window.pending.push(resolve))},onRustSidecarStatus:cb=>{window.fixtureStatus=cb;return()=>{window.fixtureStatus=null}},resumeOperationalRecoveryTask:async()=>{window.events.push('resume');return{success:true}}};true`);
 await run(fs.readFileSync(bundle,'utf8')+';true');await wait(()=>run('window.pending.length===1'));
 await run(`window.fixtureStatus({state:'stopping',capabilities:[]});window.pending[0]({success:true,profileId:'p',partition:'persist:profile-p',availability:'available',destination:{origin:'https://synthetic.invalid'},entries:[{task_id:'stale',objective:'Old task',active_owner:false,needs_user_input:false,revision:1,record_sha256:'a'.repeat(64)}]})`);
 await run("window.dispatchEvent(new Event('focus'));true");await delay(80);assert.equal(await run('window.pending.length'),1);assert.equal(await run("!!document.querySelector('[data-recovery-task=stale]')"),false);
 await run("window.fixtureStatus({state:'ready',capabilities:[]})");await wait(()=>run('window.pending.length===2'));
 await run(`window.pending[1]({success:true,profileId:'p',partition:'persist:profile-p',availability:'available',destination:{origin:'https://synthetic.invalid'},entries:[{task_id:'fresh',objective:'Fresh task',active_owner:false,needs_user_input:false,revision:2,record_sha256:'b'.repeat(64)}]})`);
 await wait(()=>run("!!document.querySelector('[data-recovery-task=fresh]')"));assert.equal(await run('window.events.length'),0);assert.equal(await run("document.querySelector('[data-recovery-resume=fresh]').disabled"),false);
 const report={passed:true,syntheticApi:true,realReactAndChromium:true,lateOldResponseDiscarded:true,focusCannotReloadWhileStopped:true,readyReloadedCatalog:true,noAutomaticResume:true,fixtureScope:'No real preload, IPC or sidecar'};fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));
}catch(error){console.error(error);process.exitCode=1;}finally{window?.destroy();fs.rmSync(root,{recursive:true,force:true});app.exit(process.exitCode||0);}})();
