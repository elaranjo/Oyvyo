const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {assertRuntimeArchitecture,assertMicrosoftRuntimeClosure}=require('../../../../src/scripts/runtime_binary_preflight.cjs');
const r=__dirname,own=JSON.parse(fs.readFileSync(path.join(r,'paths-final.json'))).stagingRoot,report={schemaVersion:1,actualForeignExecution:false,knownPinnedArtifacts:true,acceptance:'not-attested',targets:[]};
for(const [platform,arch]of[['darwin','arm64'],['linux','x64'],['win32','x64']]){
 const target=platform+'-'+arch,base=path.join(own,target),row={target,artifacts:[],microsoftDependencies:[]};
 for(const folder of ['llama-runtime','onnxruntime']){
  const dir=path.join(base,folder),m=JSON.parse(fs.readFileSync(path.join(dir,'oyvyo-runtime-manifest.json')));
  for(const[name,pin]of Object.entries(m.files)){const file=path.join(dir,name),b=fs.readFileSync(file);assert.equal(b.length,pin.sizeBytes);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),pin.sha256);if(name===(m.executable||m.binary)||/\.(?:dll|dylib)$|\.so(?:\.\d+)*$/i.test(name)){const info=assertRuntimeArchitecture(file,platform,arch);row.artifacts.push({file:folder+'/'+name,...info});if(platform==='win32'){const required=info.imports.filter(n=>/^(?:msvcp|vcruntime|concrt)\d.*\.dll$/i.test(n));row.microsoftDependencies.push(...required);}}}
 }
 row.microsoftDependencies=[...new Set(row.microsoftDependencies)].sort();if(platform==='win32'){try{assertMicrosoftRuntimeClosure(path.join(base,'onnxruntime','onnxruntime.dll'),[path.join(base,'onnxruntime'),path.join(base,'llama-runtime')]);throw new Error('Missing C++ runtime unexpectedly accepted');}catch(e){assert.match(e.message,/requires external Microsoft C\+\+ runtime/);row.expectedMissingDependencyFailure=e.message;}}
 report.targets.push(row);
}
fs.writeFileSync(path.join(r,'inspection-final.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.targets.map(t=>({target:t.target,binaries:t.artifacts.length,missingMicrosoftDependencies:t.microsoftDependencies}))));
