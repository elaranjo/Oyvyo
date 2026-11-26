from pathlib import Path
import os,subprocess,json
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_SIDECAR_PATH']=str(Path('target/release/oyvyo-agent').resolve());env['OYVYO_MODELS_DIR']='/Users/ernanelaranjo/Library/Application Support/oyvyo/models';env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None)
receipts=[]
for n in range(1,4):
 out=r/f'round-{n}';assert not out.exists()
 with(r/f'round-{n}.log').open('w')as log:
  p=subprocess.Popen(['node','src/scripts/verify_visual_image_lifetime.cjs',str(out)],env=env,stdout=log,stderr=subprocess.STDOUT);(r/'running-process.json').write_text(json.dumps({'round':n,'pid':p.pid}));print({'startedRound':n,'pid':p.pid},flush=True);code=p.wait()
 d=json.loads((out/'results.json').read_text());receipts.append({'round':n,'exitCode':code,'passed':d['passed']});(r/'processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipts[-1],flush=True);assert code==0 and d['passed']
