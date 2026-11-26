const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{fork,execFileSync}=require('node:child_process');
if(process.argv.includes('--child')){
 (async()=>{
  const root=process.env.OYVYO_FILE_CHILD_ROOT,mode=process.env.OYVYO_FILE_CHILD_MODE,modulePath=process.env.OYVYO_FILE_COMPILED;
  const {writeVerifiedNativeFile}=require(modulePath);const destination=path.join(root,'selected.pdf'),other=path.join(root,'preserved.txt'),payload=Buffer.from('%PDF-1.7\nSynthetic public fixture\n%%EOF');await fsp.writeFile(other,'PRESERVED');
  const rename=fsp.rename,open=fsp.open;let replaced=false,attempted=false;
  fsp.rename=async(...args)=>{await rename(...args);if(args[1]===destination&&mode!=='regular'){
   await fsp.unlink(destination);if(mode==='fifo')execFileSync('/usr/bin/mkfifo',[destination]);else if(mode==='symlink')await fsp.symlink(other,destination);else if(mode==='directory')await fsp.mkdir(destination);replaced=true;
  }};
  fsp.open=async(file,flags,...rest)=>{if(file===destination){attempted=true;process.send?.({phase:'post-commit-open-requested',mode,nonblocking:Boolean(flags&fs.constants.O_NONBLOCK),fifo:mode==='fifo'&&fs.lstatSync(destination).isFIFO()});}return open(file,flags,...rest);};
  let receipt,error;
  try{receipt=await writeVerifiedNativeFile(destination,payload,()=>true);}catch(e){error={name:e.name,committed:e.committed};}finally{fsp.rename=rename;fsp.open=open;}
  const entries=await fsp.readdir(root),stat=await fsp.lstat(destination);const result={mode,replaced,postCommitOpenAttempted:attempted,receiptStatus:receipt?.status,error,stagingRemaining:entries.some(n=>n.startsWith('.oyvyo-export-')),foreignPreserved:(await fsp.readFile(other,'utf8'))==='PRESERVED',destinationKind:stat.isFIFO()?'fifo':stat.isSymbolicLink()?'symlink':stat.isDirectory()?'directory':'file'};
  result.passed=result.foreignPreserved&&!result.stagingRemaining&&(mode==='regular'?receipt?.status==='delivered'&&stat.isFile():error?.name==='NativeFileDeliveryError'&&error.committed===true);
  process.send?.({phase:'settled',result});process.disconnect();
 })().catch(e=>{process.send?.({phase:'error',error:String(e.stack||e)});process.exitCode=1;process.disconnect();});
}else{
 (async()=>{
  assert(process.platform!=='win32','Native FIFO proof requires POSIX');assert(process.env.OYVYO_FILE_READBACK_DIR);const out=path.resolve(process.env.OYVYO_FILE_READBACK_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
  const compiled=path.resolve(process.env.OYVYO_FILE_COMPILED||'dist/tools/native_file_delivery.js'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const report={schemaVersion:1,passed:false,actualPosixFilesystem:true,actualFifo:true,syntheticPathReplacementRace:true,actualOsDialog:false,electron:false,agentOrModel:false,acceptance:'not-attested',effectiveCompiledPath:path.relative(process.cwd(),compiled),cases:[],frozenSha256:{[path.relative(process.cwd(),__filename)]:sha(__filename),[path.relative(process.cwd(),compiled)]:sha(compiled)}};
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-export-readback-'));
  try{for(const mode of ['fifo','regular','symlink','directory']){
   const childRoot=path.join(root,mode);fs.mkdirSync(childRoot);let openRequest,result,settled=false,timer,liveAtTimeout=false,terminationRequested=false;
   const child=fork(__filename,['--child'],{env:{...process.env,OYVYO_FILE_CHILD_ROOT:childRoot,OYVYO_FILE_CHILD_MODE:mode,OYVYO_FILE_COMPILED:compiled},stdio:['ignore','pipe','pipe','ipc']});let stderr='';child.stderr.on('data',d=>{stderr+=d;});child.stdout.resume();
   const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.on('message',message=>{
    if(message.phase==='post-commit-open-requested'){openRequest=message;if(mode==='fifo')timer=setTimeout(()=>{
     if(settled)return;try{process.kill(child.pid,0);liveAtTimeout=true;terminationRequested=child.kill('SIGTERM');}catch(e){reject(e);}
    },1000);}
    if(message.phase==='settled'){settled=true;result=message.result;clearTimeout(timer);}
    if(message.phase==='error'){clearTimeout(timer);reject(new Error(message.error));}
   });child.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal});});});
   const deadline=setTimeout(()=>{if(!settled){terminationRequested=child.kill('SIGTERM');}},10000);let exit;try{exit=await closed;}finally{clearTimeout(deadline);clearTimeout(timer);}
   report.cases.push({mode,passed:!!result?.passed,settled,openRequest,liveAtTimeout,terminationRequested,exit,...(result?{result}:{}),...(stderr?{stderr}:{}),postExitChildAbsent:child.exitCode!==null||child.signalCode!==null});
  }report.passed=report.cases.every(c=>c.passed);}catch(e){report.error=String(e.stack||e);}finally{fs.rmSync(root,{recursive:true,force:true});report.temporaryDataRemoved=!fs.existsSync(root);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');}
  console.log(JSON.stringify({passed:report.passed,cases:report.cases.map(c=>({mode:c.mode,passed:c.passed,settled:c.settled,liveAtTimeout:c.liveAtTimeout})),error:report.error}));if(!report.passed)process.exitCode=1;
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
