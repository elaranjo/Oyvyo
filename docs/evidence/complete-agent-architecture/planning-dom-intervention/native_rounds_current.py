from pathlib import Path
import os,subprocess,json,time,shutil,hashlib

root=Path(__file__).resolve().parent/'current-matrix';root.mkdir(exist_ok=False);env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH']
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
main='src/scripts/smoke_human_activity_main.cjs';read_probe='src/scripts/verify_planning_observation_reads.cjs'
modes=['planning-dom-unknown','planning-admission','planning','planning-unknown','execution','assessment-effect','assessment-completion','prolonged-planning']
config={'repetitions':3,'mainModes':modes,'readCasesPerProcess':5,'prolongedWaitMs':140000,'afterResumeDelayMs':12000,
 'producerSha256':{p:sha(p) for p in [main,read_probe]},'acceptance':'not-attested',
 'criteria':'Unknown DOM receipt must abort current stream, preserve native activity/url, same task/budgets, zero automated or HTTP physical actions, unknown rather than human provenance, durable delivery and normal shutdown. Real Chromium timeout, metadata-only control, owner retained through late protocol settlement and context reuse. Other task modes retain existing criteria; local fixture judgments/input/focus, no manual/model-quality/platform acceptance.'}
assert not (root/'matrix-frozen-before-run.json').exists();(root/'matrix-frozen-before-run.json').write_text(json.dumps(config,indent=2)+'\n')
rows=[]
def run(label,args,settings):
 out=root/label;assert not out.exists();out.parent.mkdir(exist_ok=True)
 cfg=env.copy();cfg.update(settings);cfg['OYVYO_HUMAN_ACTIVITY_REPORT_DIR']=str(out);cfg['OYVYO_PLANNING_READ_DIR']=str(out)
 with out.with_suffix('.log').open('w') as log:p=subprocess.run(args,env=cfg,stdout=log,stderr=subprocess.STDOUT)
 report=json.loads((out/'results.json').read_text());temp=Path(report['temporaryRoot']);assert temp.name.startswith(('oyvyo-human-activity-','oyvyo-planning-reads-'))
 existed=temp.exists();deadline=time.monotonic()+10
 while temp.exists():
  seen=subprocess.run(['lsof','-F','p','+D',str(temp)],capture_output=True,text=True)
  if seen.returncode==1 and not seen.stdout.strip() and not seen.stderr.strip():shutil.rmtree(temp);break
  assert time.monotonic()<deadline,seen.stdout
  time.sleep(.2)
 row={'label':label,'producerExitCode':p.returncode,'passed':report['passed'],'frozenInputsUnchanged':report['frozenInputsUnchanged'],
  'temporaryRoot':str(temp),'existedAfterExit':existed,'removed':not temp.exists(),'onlyOwnRoot':True,'noOpenHandlesAtRemoval':True}
 rows.append(row);(root/'matrix-receipts.json').write_text(json.dumps(rows,indent=2)+'\n');print(json.dumps(row),flush=True)
 assert p.returncode==0 and report['passed'] and report['frozenInputsUnchanged'],(label,report.get('failure') or report.get('error'))
for i in range(1,4):
 assert all(sha(p)==h for p,h in config['producerSha256'].items())
 run(f'read-final-{i}',['node_modules/.bin/electron','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling',read_probe],{})
for i in range(1,4):
 for mode in modes:
  assert all(sha(p)==h for p,h in config['producerSha256'].items())
  run(f'final-{i}/{mode}',['node',main],{'OYVYO_HUMAN_ACTIVITY_MODE':mode,'OYVYO_HUMAN_ACTIVITY_DELAY_MS':'140000','OYVYO_HUMAN_ACTIVITY_AFTER_RESUME_MS':'12000'})
