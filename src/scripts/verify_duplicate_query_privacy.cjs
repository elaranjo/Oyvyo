const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager'),{TASK_OBSERVATION}=require('../../dist/core/browser_task_runtime'),{copyVerifiedNativeUrl}=require('../../dist/tools/native_clipboard_delivery');
const privacyPath=process.env.OYVYO_PRIVACY_COMPILED?path.resolve(process.env.OYVYO_PRIVACY_COMPILED):path.resolve('dist/security/agent_context_privacy.js');
const {sanitizeAgentObservation,agentClipboardUrlAllowed,agentPageSourceAllowed}=require(privacyPath);
assert(process.env.OYVYO_QUERY_PRIVACY_DIR);const out=path.resolve(process.env.OYVYO_QUERY_PRIVACY_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,privacyPath,'src/core/browser_manager.ts','dist/core/browser_manager.js','src/core/browser_task_runtime.ts','dist/core/browser_task_runtime.js','src/tools/native_clipboard_delivery.ts','dist/tools/native_clipboard_delivery.js'];
const report={schemaVersion:1,passed:false,actualChromiumObservation:true,syntheticPrivateValue:true,syntheticModelAndClipboardSinks:true,actualProviderOrOsClipboard:false,rust:false,acceptance:'not-attested',effectivePrivacyCompiledPath:path.relative(process.cwd(),privacyPath),cases:[],frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-query-privacy-'));app.setPath('userData',temp);app.on('window-all-closed',()=>{});let win,manager,server;
(async()=>{try{
 await app.whenReady();const secret='opaque_private_fixture_4931';
 server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><h1>Public form</h1><input id="apiToken" name="apiToken" type="text" value="'+secret+'">');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 win=new BrowserWindow({show:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});
 const base='http://127.0.0.1:'+server.address().port;
 const encoded=value=>[...Buffer.from(value)].map(byte=>'%'+byte.toString(16).padStart(2,'0')).join('').replace(/%/g,'%25').replace(/%/g,'%25');
 const containsPrivate=value=>{for(let i=0;i<12;i++){if(value.includes(secret))return true;const next=value.replace(/(?:%[a-f\d]{2})+/gi,s=>Buffer.from(s.replace(/%/g,''),'hex').toString('utf8'));if(next===value)return false;value=next;}return value.includes(secret);};
 for(const mode of ['private-later-duplicate','private-parameter-name','public-duplicates','private-encoded-query','private-encoded-name','private-encoded-path','private-encoded-fragment','private-malformed-path','public-encoded-query']){
  const suffix=mode==='private-later-duplicate'?'?q=public&q='+secret+'&q=other':mode==='private-parameter-name'?'?'+secret+'=public&q=first&q=second':mode==='private-encoded-query'?'?q='+encoded(secret):mode==='private-encoded-name'?'?'+encoded(secret)+'=public':mode==='private-encoded-path'?'public/'+encoded(secret):mode==='private-encoded-fragment'?'#'+encoded(secret):mode==='private-malformed-path'?'bad%ZZ/'+encoded(secret):mode==='public-encoded-query'?'?q='+encoded('public value'):'?q=first%20public&q=second&empty=';
  await win.loadURL(base+'/'+suffix);if(!manager.getClient())assert(await manager.attachToWebContents(win.webContents,'query-privacy'));
  const raw=await manager.evaluateAgent(TASK_OBSERVATION);assert(raw.fields.some(f=>f.type==='text'&&f.name==='apiToken'&&f.value===secret));
  const safe=sanitizeAgentObservation(raw),payload=JSON.stringify(safe),allowed=agentClipboardUrlAllowed(safe);let writes=0,clipboard='',privateWritten=false;
  const sink={writeText:value=>{writes++;privateWritten=containsPrivate(value);clipboard=value;},readText:()=>clipboard};
  const receipt=allowed?await copyVerifiedNativeUrl(raw.url,sink,()=>true):undefined;
  const privateSource=!mode.startsWith('public-');const modelPrivate=containsPrivate(payload),safeUrlPrivate=containsPrivate(safe.url),pageExportAllowed=agentPageSourceAllowed(safe);
  const passed=!modelPrivate&&!safeUrlPrivate&&!pageExportAllowed&&(privateSource?!allowed&&writes===0&&safe.privacy.urlRedacted===true:allowed&&writes===1&&receipt?.status==='copied'&&!privateWritten&&safe.url===raw.url);
  report.cases.push({mode,passed,observedSensitiveTextField:true,rawUrlPrivate:containsPrivate(raw.url),sanitizedModelPayloadPrivate:modelPrivate,sanitizedUrlPrivate:safeUrlPrivate,urlRedacted:safe.privacy.urlRedacted,clipboardAllowed:allowed,clipboardWrites:writes,privateWritten,pageExportAllowed,publicUrlPreserved:!privateSource&&safe.url===raw.url});
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();if(server)await new Promise(r=>server.close(r));report.closedNativeSurfaces=!win||win.isDestroyed();
 try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));app.exit(process.exitCode||0);
}})();
