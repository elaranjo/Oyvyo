from pathlib import Path
import json,subprocess,os
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_BUDGET_UI_CANDIDATE']=str(r/'candidate-input.json');env['OYVYO_BUDGET_UI_CORPUS']=str(r/'real-corpus.json');receipts=[]
for mode,n in [('cancel',1),('budget',1),('budget',2),('budget',3),('cancel',2),('cancel',3)]:
 p=r/f'{mode}-{n}';runenv={**env,'OYVYO_BUDGET_UI_MODE':mode}
 if not(p/'results.json').exists():
  with(r/f'{mode}-{n}.log').open('w')as log:process=subprocess.run(['node','src/scripts/evaluate_local_budget_ui.cjs',str(p)],env=runenv,stdout=log,stderr=subprocess.STDOUT,timeout=360)
  assert process.returncode==0,(mode,n,process.returncode)
 d=json.loads((p/'results.json').read_text());assert d['passed']and d['mode']==mode and d['mainExit']=={'code':0,'signal':None}and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()
 receipt={'mode':mode,'round':n,'passed':True,'normalExit':True,'profileRemoved':True};receipts.append(receipt);(r/'real-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipt),flush=True)
