from pathlib import Path
import os,subprocess,json,hashlib
r=Path(__file__).resolve().parent;root=r/'candidate';root.mkdir();env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_MODELS_DIR']='/Users/ernanelaranjo/Library/Application Support/oyvyo/models';env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None);sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();before=sha(r/'policy.json');(r/'policy-before-candidate.json').write_text(json.dumps({'policySha256':before,'producerSha256':sha('src/scripts/benchmark_showui_resources.cjs'),'policyWrittenBeforeFirstSpawn':True},indent=2)+'\n');receipts=[]
for n in range(1,4):
 out=root/f'round-{n}';assert not out.exists()
 with(root/f'round-{n}.log').open('w')as log:
  p=subprocess.Popen(['node','src/scripts/benchmark_showui_resources.cjs',str(out),str(r/'frozen-before.json')],env=env,stdout=log,stderr=subprocess.STDOUT);(r/'running-process.json').write_text(json.dumps({'round':n,'pid':p.pid}));print({'startedRound':n,'pid':p.pid},flush=True);code=p.wait()
 d=json.loads((out/'results.json').read_text());receipts.append({'round':n,'exitCode':code,'passed':d['passed']});(r/'processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipts[-1],flush=True);assert code==0 and d['passed'];assert sha(r/'policy.json')==before
