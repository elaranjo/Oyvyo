from pathlib import Path
import os,subprocess,json,time,hashlib
r=Path(__file__).resolve().parent;v=json.loads((r/'paths.json').read_text());env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_BENCH_OUTPUT']=str(r/'benchmark.json');env['OYVYO_BENCH_MODELS_DIR']='/Users/ernanelaranjo/Library/Application Support/oyvyo/models';env['OYVYO_BENCH_REPETITIONS']='3';env['OYVYO_BENCH_FIXTURE_TIMEOUT_MS']='20000';env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None)
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();files=['src/scripts/benchmark_browser_runtime.cjs','src/scripts/browser_benchmark_process.cjs'];frozen={p:sha(p)for p in files};(r/'producer-frozen.json').write_text(json.dumps(frozen,indent=2)+'\n')
with(r/'benchmark.log').open('w')as log:
 p=subprocess.Popen(['node','src/scripts/benchmark_browser_runtime.cjs',str(Path(v['bundle'])/'Contents/MacOS/Oyvyo')],env=env,stdout=log,stderr=subprocess.STDOUT);(r/'running-process.json').write_text(json.dumps({'pid':p.pid,'startedAt':time.time()},indent=2)+'\n');print(p.pid,flush=True);code=p.wait()
assert all(sha(p)==h for p,h in frozen.items());(r/'benchmark-process.json').write_text(json.dumps({'pid':p.pid,'exitCode':code,'producerInputsUnchanged':True,'endedAt':time.time()},indent=2)+'\n');print({'exitCode':code},flush=True);raise SystemExit(code)
