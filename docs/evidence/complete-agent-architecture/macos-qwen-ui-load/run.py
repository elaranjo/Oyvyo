from pathlib import Path
import json,os,subprocess,hashlib
r=Path(__file__).resolve().parent;v=json.loads((r/'bundle-reference.json').read_text());f=json.loads((r/'frozen-before.json').read_text());env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None);sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert all(sha(p)==h for p,h in f['compiledSha256'].items());receipts=[]
for n in range(1,4):
 out=r/f'round-{n}';assert not out.exists()
 with(r/f'round-{n}.log').open('w')as log:
  p=subprocess.Popen(['node','src/scripts/benchmark_packaged_qwen.cjs',v['bundle'],'/Users/ernanelaranjo/Library/Application Support/oyvyo/models',str(out)],env=env,stdout=log,stderr=subprocess.STDOUT);(r/'running-process.json').write_text(json.dumps({'pid':p.pid,'round':n}));print({'startedRound':n,'pid':p.pid},flush=True);code=p.wait()
 d=json.loads((out/'results.json').read_text());item={'round':n,'passed':d['passed'],'exitCode':code,'profileRemovedAfterExit':d.get('temporaryRootRemoved'),'remainingObservedPids':d.get('remainingObservedPids'),'phases':len(d['phases'])};receipts.append(item);(r/'processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(item,flush=True);assert code==0 and d['passed'],d.get('error')
assert all(sha(p)==h for p,h in f['compiledSha256'].items())
