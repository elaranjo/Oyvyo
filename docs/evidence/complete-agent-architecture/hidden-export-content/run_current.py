from pathlib import Path
import json,os,subprocess,time,shutil
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None);electron=str(Path('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron').resolve());receipts=json.loads((r/'native-processes.json').read_text())
assert (r/'frozen-before.json').is_file() and (r/'before/dist/security/agent_context_privacy.js').is_file() and (r/'before/task-observation.json').is_file()
def alive(pid):
 try:os.kill(pid,0);return True
 except ProcessLookupError:return False
for mode,n in [('current',1),('current',2),('current',3)]:
 out=r/f'{mode}-{n}';assert not out.exists();known=set()
 with(r/f'{mode}-{n}.log').open('w')as log:
  p=subprocess.Popen([electron,'src/scripts/verify_hidden_export_content.cjs',str(out),mode,str(r/'current-candidate.json'),str(r/'before/dist/security/agent_context_privacy.js'),str(r/'before/task-observation.json')],env=env,stdout=log,stderr=subprocess.STDOUT);(r/'running-process.json').write_text(json.dumps({'pid':p.pid,'mode':mode,'round':n}));print({'startedPid':p.pid,'mode':mode,'round':n},flush=True)
  while p.poll()is None:
   rows=[]
   for line in subprocess.check_output(['ps','-axo','pid=,ppid='],text=True).splitlines():
    bits=line.split()
    if len(bits)==2:rows.append(tuple(map(int,bits)))
   own={p.pid};size=-1
   while size!=len(own):
    size=len(own);own.update(pid for pid,parent in rows if parent in own)
   known.update(own);time.sleep(.2)
  code=p.wait()
 d=json.loads((out/'results.json').read_text());deadline=time.monotonic()+10
 while any(alive(pid)for pid in known)and time.monotonic()<deadline:time.sleep(.1)
 remaining=[pid for pid in known if alive(pid)];root=Path(d['temporaryRoot']);removed=False
 if not remaining:shutil.rmtree(root);removed=not root.exists()
 receipt={'mode':mode,'round':n,'pid':p.pid,'exitCode':code,'passed':d['passed'],'cases':len(d['cases']),'remainingObservedPids':remaining,'rootRemovedAfterTerminalExit':removed};receipts.append(receipt);(r/'native-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipt,flush=True);assert code==0 and d['passed']and not remaining and removed,d.get('error')
