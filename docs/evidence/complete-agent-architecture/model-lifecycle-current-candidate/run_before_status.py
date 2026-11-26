from pathlib import Path
import json,hashlib,os,subprocess,tempfile,time,shutil
r=Path(__file__).resolve().parent;repo=Path.cwd();f=json.loads((r/'status-reader-before-candidate.json').read_text());env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_MODELS_DIR']='/Users/ernanelaranjo/Library/Application Support/oyvyo/models';env['OYVYO_LLAMA_SERVER']=str(repo/'build-resources/llama-runtime/llama-server');env['OYVYO_LAYA_MODEL_DIR']=env['OYVYO_MODELS_DIR']+'/laya/laya-english/68f27dfe5a27a54fb2b1fefc432f43f972e90868';env['OYVYO_ONNXRUNTIME']=str(repo/'build-resources/onnxruntime/libonnxruntime.1.30.0.dylib');env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None)
for k in ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy']:env[k]='http://127.0.0.1:9'
env['NO_PROXY']=env['no_proxy']='127.0.0.1,localhost';write=lambda p,v:Path(p).write_text(json.dumps(v,indent=2)+'\n');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();receipts=[]
def rows():
 result=[]
 for line in subprocess.check_output(['ps','-axo','pid=,ppid=,rss=,pcpu=,comm='],text=True).splitlines():
  p=line.strip().split(None,4)
  if len(p)==5:
   try:result.append({'pid':int(p[0]),'parent':int(p[1]),'rssKiB':int(p[2]),'cpuPercent':float(p[3]),'comm':p[4]})
   except ValueError:pass
 return result
assert sha(f['producer'])==f['producerSha256'];assert all(sha(p)==h for p,h in f['compiledSha256'].items())
for n in range(1,2):
 out=r/f'status-reader-before-{n}';assert not out.exists();root=Path(tempfile.mkdtemp(prefix='oyvyo-combined-parent-'));samples=[];seen={};start=time.monotonic()
 with(r/f'status-reader-before-{n}.log').open('w')as log:
  child=subprocess.Popen(['node',f['producer'],str(out),str(r/'status-reader-before-candidate.json')],env={**env,'TMPDIR':str(root)},stdout=log,stderr=subprocess.STDOUT);write(r/'status-reader-before-running-process.json',{'pid':child.pid,'round':n,'temporaryRoot':str(root)});print(json.dumps({'started':n,'pid':child.pid}),flush=True)
  while child.poll()is None:
   current=rows();owned={child.pid}
   while True:
    extra={p['pid']for p in current if p['parent']in owned}-owned
    if not extra:break
    owned.update(extra)
   subset=[p for p in current if p['pid']in owned];seen.update({p['pid']:p['comm']for p in subset});samples.append({'elapsedMs':round((time.monotonic()-start)*1000),'rssKiBSum':sum(p['rssKiB']for p in subset),'cpuPercentSum':sum(p['cpuPercent']for p in subset),'processes':[{**p,'comm':Path(p['comm']).name}for p in subset]})
   if len(samples)%20==0:write(r/f'status-reader-before-{n}-samples.json',samples)
   time.sleep(.25)
  code=child.wait()
 write(r/f'status-reader-before-{n}-samples.json',samples);d=json.loads((out/'results.json').read_text());alive=[p['pid']for p in rows()if seen.get(p['pid'])==p['comm']];assert not alive,alive;shutil.rmtree(root);item={'round':n,'passed':d['passed'],'exitCode':code,'remainingOwnedPids':alive,'rootRemovedAfterTerminalExit':not root.exists(),'diagnosticPeakRssKiB':max(p['rssKiBSum']for p in samples),'wallMs':round((time.monotonic()-start)*1000),'notUiOrPerformanceAcceptance':True};receipts.append(item);write(r/'status-reader-before-processes.json',receipts);print(json.dumps(item),flush=True);assert code==1 and not d['passed'] and 'Published Laya status during visual inference exceeded' in d.get('error',''),d
