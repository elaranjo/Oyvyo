from pathlib import Path
import os,subprocess,json,time,shutil
root=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];cleanup=[]
for i in ['before',1,2,3]:
 out=root/('before' if i=='before' else f'final-{i}');env['OYVYO_WINDOW_INPUT_DIR']=str(out)
 if i!='before':
  with (root/f'final-{i}.log').open('w') as f:p=subprocess.run(['node_modules/.bin/electron','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling','src/scripts/verify_window_chrome_intervention.cjs'],env=env,stdout=f,stderr=subprocess.STDOUT)
 report=json.loads((out/'results.json').read_text());code=1 if i=='before' else p.returncode
 assert (i=='before' or code==0 and report['passed']) and report['frozenInputsUnchanged']
 temp=Path(report['temporaryRoot']);assert temp.name.startswith('oyvyo-window-input-')
 existed=temp.exists();deadline=time.monotonic()+10;openHandles=[]
 while temp.exists():
  seen=subprocess.run(['lsof','-F','p','+D',str(temp)],capture_output=True,text=True)
  openHandles=[l for l in seen.stdout.splitlines() if l.startswith('p')]
  if not openHandles:
   assert seen.returncode==1 and not seen.stderr.strip(),seen.stderr
   shutil.rmtree(temp);break
  assert time.monotonic()<deadline,openHandles
  time.sleep(.2)
 cleanup.append({'round':i,'producerExitCode':code,'temporaryRoot':str(temp),'existedAfterExit':existed,'openHandlesAtRemoval':openHandles,'removed':not temp.exists(),'onlyOwnRoot':True})
 print(json.dumps({'round':i,'passed':report['passed'],'cases':len(report['cases']),'exitCode':code}))
(root/'native-cleanup.json').write_text(json.dumps(cleanup,indent=2)+'\n')
