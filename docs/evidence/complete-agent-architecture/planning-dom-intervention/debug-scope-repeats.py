import subprocess,os,json
from pathlib import Path
r=Path(__file__).resolve().parent
e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH'];e['OYVYO_HUMAN_ACTIVITY_MODE']='planning';e['OYVYO_HELD_SCOPE_DIAGNOSTICS']='1'
for i in range(11,19):
 d=r/f'debug-planning-{i}';e['OYVYO_HUMAN_ACTIVITY_REPORT_DIR']=str(d)
 with d.with_suffix('.log').open('w') as f:p=subprocess.run(['node',str(r/'debug-producer.cjs')],env=e,stdout=f,stderr=subprocess.STDOUT)
 a=json.loads((d/'results.json').read_text());print(i,p.returncode,a['plannerRequests'],flush=True)
 if a['plannerRequests']==0:break
