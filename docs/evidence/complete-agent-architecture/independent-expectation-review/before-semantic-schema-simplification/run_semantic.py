from pathlib import Path
import os,subprocess,json,time,tempfile,hashlib,shutil
r=Path(__file__).resolve().parent;repo=Path.cwd();read=lambda p:json.loads(Path(p).read_text());write=lambda p,d:Path(p).write_text(json.dumps(d,indent=2)+'\n');f=read(r/'current-candidate.json');models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for data in iter(lambda:stream.read(1024*1024),b''):h.update(data)
 return h.hexdigest()
def verify():
 assert all(sha(p)==h for p,h in f['compiledSha256'].items());assert all(sha(p)==h for p,h in f['producerSha256'].items());assert all(sha(p)==h for p,h in f['runtimeSha256'].items());assert all(sha(models/p)==h for p,h in f['modelPins'].items())
def processes():
 rows=[]
 for line in subprocess.check_output(['ps','-axo','pid=,ppid=,rss=,pcpu=,comm='],text=True).splitlines():
  p=line.strip().split(None,4)
  if len(p)==5:
   try:rows.append({'pid':int(p[0]),'parent':int(p[1]),'rssKiB':int(p[2]),'cpuPercent':float(p[3]),'comm':p[4]})
   except ValueError:pass
 return rows
verify();write(r/'semantic-verified-before.json',{'allFrozenInputsAndSourceWeightsVerified':True,'modelPins':f['modelPins'],'compiledSubjects':len(f['compiledSha256']),'createdAtEpoch':time.time()})
env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_SIDECAR_PATH']=str(repo/'target/release/oyvyo-agent');env['OYVYO_MODELS_DIR']=str(models);env['OYVYO_LLAMA_SERVER']=str(repo/'build-resources/llama-runtime/llama-server');env['OYVYO_LAYA_MODEL_DIR']=str(models/'laya/laya-english/68f27dfe5a27a54fb2b1fefc432f43f972e90868');env['OYVYO_ONNXRUNTIME']=str(repo/'build-resources/onnxruntime/libonnxruntime.1.30.0.dylib');env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None)
for key in ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy']:env[key]='http://127.0.0.1:9'
env['NO_PROXY']=env['no_proxy']='127.0.0.1,localhost'
receipts=[]
for n in range(1,2):
 for kind,script,envname in [('semantic-development','unused','unused')]:
  out=r/f'{kind}-{n}';assert not out.exists();out.mkdir();owned=Path(tempfile.mkdtemp(prefix='oyvyo-model-lifecycle-'));runenv={**env,'OYVYO_EXPECTATION_CASES':str((r/'semantic-development-cases.json').resolve()),'TMPDIR':str(owned)};samples=[];seen={};started=time.monotonic()
  with(r/f'{kind}-{n}.log').open('w')as log:
   child=subprocess.Popen(['cargo','test','--locked','-p','oyvyo-agent-sidecar','installed_qwen_reviews_public_expectation_development_cases','--','--ignored','--nocapture'],env=runenv,stdout=log,stderr=subprocess.STDOUT);write(r/'semantic-running-process.json',{'pid':child.pid,'kind':kind,'round':n,'temporaryRoot':str(owned),'startedAtEpoch':time.time()});print(json.dumps({'started':kind,'round':n,'pid':child.pid}),flush=True)
   while child.poll()is None:
    rows=processes();ownedPids={child.pid}
    while True:
     additions={x['pid']for x in rows if x['parent']in ownedPids}-ownedPids
     if not additions:break
     ownedPids.update(additions)
    current=[x for x in rows if x['pid']in ownedPids];seen.update({x['pid']:x['comm']for x in current});sample={'elapsedMs':round((time.monotonic()-started)*1000),'rssKiBSum':sum(x['rssKiB']for x in current),'cpuPercentSum':sum(x['cpuPercent']for x in current),'processes':[{**x,'comm':Path(x['comm']).name}for x in current]};samples.append(sample)
    if len(samples)%20==0:write(r/f'{kind}-{n}-samples.json',samples)
    time.sleep(.25)
   code=child.wait()
  write(r/f'{kind}-{n}-samples.json',samples);d={'passed':code==0};write(out/'results.json',d);after=processes();survivors=[{**x,'comm':Path(x['comm']).name}for x in after if seen.get(x['pid'])==x['comm']];assert not survivors,survivors;assert not any(str(owned)in x['comm']for x in after);shutil.rmtree(owned)
  peak=max((s['rssKiBSum']for s in samples),default=0);item={'kind':kind,'round':n,'passed':d.get('passed')is True,'exitCode':code,'normalExit':code==0,'observedProcesses':len(seen),'remainingOwnedPids':survivors,'rootRemovedAfterTerminalExit':not owned.exists(),'wallMs':round((time.monotonic()-started)*1000),'diagnosticAggregatePeakRssKiB':peak,'notUiOrPerformanceAcceptance':True};receipts.append(item);write(r/'semantic-processes.json',receipts);print(json.dumps(item),flush=True)
  assert code==0 and d.get('passed')is True,(kind,n,d.get('error'));assert not d.get('emergencyCleanup',0)and not d.get('emergencyWorkerCleanup',0)
verify();write(r/'semantic-verified-after.json',{'allFrozenInputsAndSourceWeightsUnchanged':True,'acceptedProcesses':len(receipts),'downloadsRequestedByOrchestrator':0,'createdAtEpoch':time.time()})
