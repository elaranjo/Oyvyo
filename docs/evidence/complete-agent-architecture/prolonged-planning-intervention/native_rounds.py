from pathlib import Path
import os, subprocess, json, hashlib, shutil, time

root=Path(__file__).resolve().parent
producer=Path('src/scripts/smoke_human_activity_main.cjs')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH']
modes=['planning-admission','planning','execution','assessment-effect','assessment-completion','prolonged-planning']
config={'repetitions':3,'modes':modes,'producerSha256':sha(producer),
 'runtimeSourceSha256':sha('src/core/browser_task_runtime.ts'),'runtimeCompiledSha256':sha('dist/core/browser_task_runtime.js'),
 'prolongedWaitMs':140000,'afterResumedPlanningBeforeClickMs':12000,
 'groundTruth':'Before-SDK input injection must produce zero obsolete provider requests: first actual provider call has newer durable observation. Prolonged fixture must observe actual85s timeout, cancel each next current stream, preserve held/release quiet, task/budgets and durable delivery, with zero automated actions for user-resolved receipt.',
 'fixtureModelsReviewsConsentFocus':True,'actualMacLockOrManualUser':False,'acceptance':'not-attested'}
assert not (root/'matrix-frozen-before-run.json').exists()
(root/'matrix-frozen-before-run.json').write_text(json.dumps(config,indent=2)+'\n')
receipts=[]
for repetition in range(1,4):
 for mode in modes:
  assert sha(producer)==config['producerSha256']
  assert sha('src/core/browser_task_runtime.ts')==config['runtimeSourceSha256']
  assert sha('dist/core/browser_task_runtime.js')==config['runtimeCompiledSha256']
  out=root/f'final-{repetition}'/mode;assert not out.exists();out.parent.mkdir(exist_ok=True)
  env['OYVYO_HUMAN_ACTIVITY_MODE']=mode;env['OYVYO_HUMAN_ACTIVITY_REPORT_DIR']=str(out)
  env['OYVYO_HUMAN_ACTIVITY_DELAY_MS']='140000';env['OYVYO_HUMAN_ACTIVITY_AFTER_RESUME_MS']='12000'
  with out.with_suffix('.log').open('w') as log:process=subprocess.run(['node',str(producer)],env=env,stdout=log,stderr=subprocess.STDOUT)
  report=json.loads((out/'results.json').read_text());temp=Path(report['temporaryRoot']);assert temp.name.startswith('oyvyo-human-activity-')
  existed=temp.exists();deadline=time.monotonic()+10
  while temp.exists():
   seen=subprocess.run(['lsof','-F','p','+D',str(temp)],capture_output=True,text=True)
   if seen.returncode==1 and not seen.stdout.strip() and not seen.stderr.strip():shutil.rmtree(temp);break
   assert time.monotonic()<deadline,seen.stdout
   time.sleep(.2)
  row={'round':repetition,'mode':mode,'producerExitCode':process.returncode,'passed':report['passed'],'cleanShutdown':report.get('cleanShutdown',False),
    'frozenInputsUnchanged':report['frozenInputsUnchanged'],'temporaryRoot':str(temp),'existedAfterExit':existed,'removed':not temp.exists(),'onlyOwnRoot':True,'noOpenHandlesAtRemoval':True}
  receipts.append(row);(root/'matrix-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(row),flush=True)
  assert process.returncode==0 and report['passed'] and report['cleanShutdown'] and report['frozenInputsUnchanged'],(mode,report.get('failure'))
