from pathlib import Path
import os,json,hashlib,subprocess,time
r=Path(__file__).resolve().parent;repo=Path.cwd();read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for data in iter(lambda:stream.read(1048576),b''):h.update(data)
 return h.hexdigest()
f=read(r/'frozen-before.json');artifacts=[json.loads(line)for line in(r/'test-build.jsonl').read_text().splitlines()if line.strip()];executables=[v['executable']for v in artifacts if v.get('reason')=='compiler-artifact'and v.get('executable')and v.get('profile',{}).get('test')and v['target']['name']=='oyvyo-agent'];assert len(executables)==1,executables
binary=Path(executables[0]);sources=list(Path('crates').rglob('*.rs'))+list(Path('crates').rglob('Cargo.toml'))+[Path('Cargo.toml'),Path('Cargo.lock')];pins={str(p):sha(p)for p in sources};pins[str(binary)]=sha(binary);pins[str(r/'run_sampling.py')]=sha(r/'run_sampling.py')
(r/'test-candidate.json').write_text(json.dumps({'sha256':pins,'modelSha256':f['modelSha256'],'runtimeSha256':f['runtimeSha256'],'scope':'test-only native generation feasibility;92productionsubjects unchanged'},indent=2)+'\n')
def verify():
 for group in [pins,f['compiledSha256'],f['modelSha256'],f['runtimeSha256']]:
  assert all(sha(p)==h for p,h in group.items())
env=os.environ.copy();env['OYVYO_MODELS_DIR']='/Users/ernanelaranjo/Library/Application Support/oyvyo/models';env['OYVYO_LLAMA_SERVER']=str(repo/'build-resources/llama-runtime/llama-server');receipts=[]
for trial in range(1,4):
 verify();output=r/f'trial-{trial}.json';assert not output.exists();env['OYVYO_TYPED_SAMPLING_OUT']=str(output)
 with(r/f'trial-{trial}.log').open('w')as log:
  p=subprocess.Popen([str(binary),'--exact','typed_expectation_host::tests::real_qwen_typed_generation_sampling','--ignored','--nocapture','--test-threads=1'],env=env,stdout=log,stderr=subprocess.STDOUT)
  started=time.monotonic();owned=set()
  while p.poll()is None:
   listing=subprocess.run(['ps','-axo','pid=,ppid='],capture_output=True,text=True,check=True).stdout
   pairs=[tuple(map(int,line.split()))for line in listing.splitlines()if len(line.split())==2];frontier={p.pid}|owned
   while True:
    found={pid for pid,ppid in pairs if ppid in frontier};fresh=found-owned
    if not fresh:break
    owned|=fresh;frontier|=fresh
   time.sleep(.25)
  exit_code=p.wait()
 report=read(output)if output.exists()else None
 alive=[]
 for pid in owned:
  check=subprocess.run(['ps','-p',str(pid),'-o','pid=,stat='],capture_output=True,text=True)
  if check.returncode==0 and check.stdout.strip():alive.append({'pid':pid,'state':check.stdout.strip()})
 verify();receipt={'trial':trial,'exitCode':exit_code,'elapsedSeconds':time.monotonic()-started,'calls':report['calls']if report else 0,'qualified':report['qualified']if report else False,'reportPresent':report is not None,'observedDescendantPids':sorted(owned),'observedDescendantsStillPresent':alive,'frozenInputsUnchanged':True};receipts.append(receipt);(r/'receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipt),flush=True)
 assert not alive,'Owned descendant still present; do not restart trial'
print(json.dumps({'processes':len(receipts),'calls':sum(v['calls']for v in receipts),'qualifiedProcesses':sum(v['qualified']for v in receipts),'notBrowserAcceptance':True}),flush=True)
