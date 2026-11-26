from pathlib import Path
import os,json,subprocess,time,tempfile,shutil,hashlib
r=Path(__file__).resolve().parent;node='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin/node';read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
artifacts=[json.loads(line)for line in(r/'rust-build.jsonl').read_text().splitlines()if line.startswith('{')];binary=next(x['executable']for x in artifacts if x.get('executable')and x['target']['name']=='oyvyo-agent');compiled=read(r/'current-candidate.json')['compiledSha256'];scripts=['src/scripts/verify_visual_call_deadline.cjs','src/scripts/verify_fixed_visual_sdk.cjs'];frozen={**compiled,binary:sha(binary),**{p:sha(p)for p in scripts},str(r/'probe_clock.cjs'):sha(r/'probe_clock.cjs'),**{p:sha(p)for p in ['crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/visual_wire_fixture.rs']}};(r/'native-frozen.json').write_text(json.dumps({'frozenSha256':frozen,'testExecutable':binary,'testExecutableIsRelease':False},indent=2)+'\n');receipts=[]
def alive(pid):
 try:os.kill(pid,0);return True
 except ProcessLookupError:return False
def run(name,args,extra):
 assert all(sha(p)==h for p,h in frozen.items());parent=Path(tempfile.mkdtemp(prefix='oyvyo-provider-budget-'));home=parent/'home';home.mkdir();tmp=parent/'tmp';tmp.mkdir();env={'PATH':'/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:/usr/bin:/bin:/usr/sbin:/sbin','HOME':str(home),'TMPDIR':str(tmp),'LANG':'en_US.UTF-8',**extra};out=r/name;known=set()
 with(r/(name+'.log')).open('w')as log:
  process=subprocess.Popen([node,*args],env=env,stdout=log,stderr=subprocess.STDOUT);(r/'running-process.json').write_text(json.dumps({'pid':process.pid,'name':name,'temporaryParent':str(parent)},indent=2)+'\n');print({'started':name,'pid':process.pid},flush=True)
  while process.poll()is None:
   rows=[tuple(map(int,b))for line in subprocess.check_output(['ps','-axo','pid=,ppid='],text=True).splitlines()if len(b:=line.split())==2];own={process.pid};size=-1
   while size!=len(own):size=len(own);own.update(pid for pid,ppid in rows if ppid in own)
   known.update(own);time.sleep(.1)
  code=process.wait()
 deadline=time.monotonic()+15
 while any(alive(pid)for pid in known)and time.monotonic()<deadline:time.sleep(.1)
 remaining=[pid for pid in known if alive(pid)];assert not remaining,remaining;shutil.rmtree(parent);d=read(out/'results.json');unchanged=all(sha(p)==h for p,h in frozen.items());receipt={'name':name,'pid':process.pid,'exitCode':code,'passed':d['passed'],'remainingObservedPids':remaining,'temporaryParent':str(parent),'temporaryParentRemovedAfterExit':not parent.exists(),'frozenInputsUnchanged':unchanged};receipts.append(receipt);(r/'process-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipt,flush=True);assert code==0 and d['passed']and unchanged,d.get('error')
run('clock-before',[str(r/'probe_clock.cjs'),str(r/'clock-before'),'before'],{})
for n in range(1,4):run(f'clock-current-{n}',[str(r/'probe_clock.cjs'),str(r/f'clock-current-{n}'),'current'],{})
for provider in ['ollama','anthropic','gemini']:
 for n in range(1,4):
  name=f'{provider}-{n}';out=r/name
  if provider=='ollama':run(name,[scripts[0]],{'OYVYO_SIDECAR_PATH':str(Path('target/release/oyvyo-agent').resolve()),'OYVYO_VISUAL_DEADLINE_REPORT_DIR':str(out)})
  else:run(name,[scripts[1]],{'OYVYO_TEST_FIXED_PROVIDER':provider,'OYVYO_TEST_FIXED_BIN':binary,'OYVYO_TEST_FIXED_REPORT_DIR':str(out)})
