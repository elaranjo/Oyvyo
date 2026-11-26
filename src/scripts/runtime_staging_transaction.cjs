// Cooperative build-time publication. Preparation never removes the active
// directory; failed activation restores it or retains an explicit recovery set.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function directoryOrAbsent(file) {
  try { const s=fs.lstatSync(file); if(!s.isDirectory()||s.isSymbolicLink())throw new Error('Runtime destination must be a regular directory'); return true; }
  catch(e){if(e.code==='ENOENT')return false;throw e;}
}
async function withRuntimeStaging(destination, prepare) {
  destination=path.resolve(destination);
  const parent=path.dirname(destination),name=path.basename(destination);
  fs.mkdirSync(parent,{recursive:true});directoryOrAbsent(destination);
  const lock=path.join(parent,'.'+name+'.staging.lock');let fd;
  try{fd=fs.openSync(lock,'wx',0o600);}catch(e){if(e.code==='EEXIST')throw new Error('Runtime staging is busy or requires recovery: '+lock);throw e;}
  const identity=fs.fstatSync(fd),token=crypto.randomUUID();let transaction,contentWritten=false,preserve=false,error;
  const owns=()=>{try{const s=fs.lstatSync(lock);if(!s.isFile()||s.isSymbolicLink()||s.size>16384||s.dev!==identity.dev||s.ino!==identity.ino)return false;if(!contentWritten)return true;const v=JSON.parse(fs.readFileSync(lock,'utf8'));return v.token===token&&v.destination===destination;}catch{return false;}};
  try {
    transaction=fs.mkdtempSync(path.join(parent,'.'+name+'.stage-'));
    const ready=path.join(transaction,'ready'),previous=path.join(transaction,'previous');fs.mkdirSync(ready);
    fs.writeFileSync(fd,JSON.stringify({schemaVersion:1,pid:process.pid,token,destination,transaction})+'\n');fs.fsyncSync(fd);contentWritten=true;
    await prepare(ready);
    if(!directoryOrAbsent(ready))throw new Error('Prepared runtime directory is absent');
    const manifest=fs.lstatSync(path.join(ready,'oyvyo-runtime-manifest.json'));
    if(!manifest.isFile()||manifest.isSymbolicLink())throw new Error('Prepared runtime manifest must be a regular file');
    if(!owns())throw new Error('Runtime staging lease changed before activation');
    const hadPrevious=directoryOrAbsent(destination);
    if(hadPrevious)fs.renameSync(destination,previous);
    try{fs.renameSync(ready,destination);}
    catch(activationError){
      if(hadPrevious){try{fs.renameSync(previous,destination);}catch(restoreError){preserve=true;throw new AggregateError([activationError,restoreError],'Runtime activation and rollback failed; recovery data retained at '+transaction+'; lease '+lock);}}
      throw activationError;
    }
  }catch(e){error=e;}
  finally {
    if(!preserve&&transaction){try{fs.rmSync(transaction,{recursive:true,force:true});}catch(e){preserve=true;error=new AggregateError(error?[error,e]:[e],'Runtime cleanup failed; inspect retained recovery data at '+transaction+'; lease '+lock);}}
    fs.closeSync(fd);
    if(!preserve&&owns()){try{fs.unlinkSync(lock);}catch(e){error=new AggregateError(error?[error,e]:[e],'Runtime staging lease cleanup failed: '+lock);}}
  }
  if(error)throw error;
  return {destination};
}
module.exports={withRuntimeStaging};
