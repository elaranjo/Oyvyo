from pathlib import Path
import os,subprocess,json
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];receipts=[]
for locale in ['en','pt-BR']:
 out=r/('ui-'+locale)
 with(r/('ui-'+locale+'.log')).open('w')as log:child=subprocess.run(['node','src/scripts/verify_agent_ui_state_matrix.cjs',str(out),locale,str(r/'candidate-input.json')],env=env,stdout=log,stderr=subprocess.STDOUT,timeout=180)
 d=json.loads((out/'results.json').read_text());receipt={'locale':locale,'exitCode':child.returncode,'passed':d['passed'],'cases':len(d['cases']),'profileRemoved':d.get('temporaryRootRemoved')};receipts.append(receipt);(r/'ui-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipt),flush=True);assert child.returncode==0 and d['passed']and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()
