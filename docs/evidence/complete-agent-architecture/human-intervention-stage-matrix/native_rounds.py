from pathlib import Path
import os, subprocess, json, time, shutil, hashlib

root = Path(__file__).resolve().parent
env = os.environ.copy()
env['PATH'] = '/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:' + env['PATH']
producer = Path('src/scripts/smoke_human_activity_main.cjs')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
modes = ['native-keyboard','native-pointer','native-held-pointer','native-scroll',
         'planning','pointer-planning','planning-unknown','execution',
         'assessment-effect','assessment-completion','assessment-effect-unknown','assessment-completion-unknown',
         'tab-switch-planning','chrome-planning','chrome-execution','chrome-assessment-effect','chrome-assessment-completion']
config = {'repetitions':3,'modes':modes,'producerSha256':sha(producer),
 'acceptance':'not-attested','groundTruth':'Independent HTTP press/effect server, SQLite checkpoint/budgets, native activity/fence, React wait status. Fixture planner/review/consent/focus; no real model quality.',
 'criteria':'All declared modes pass three independent terminal main processes; no obsolete press, action replay, task or budget reset; stream abort/reobserve and exact physical effect count. Chrome holds cause no new planning/mutation/page refocus. Sources/binary frozen per process; no alternative models or external accounts.'}
assert not (root/'matrix-frozen-before-run.json').exists()
(root/'matrix-frozen-before-run.json').write_text(json.dumps(config,indent=2)+'\n')
receipts = []
for repetition in range(1,4):
    for mode in modes:
        assert sha(producer) == config['producerSha256']
        out = root/f'round-{repetition}'/mode
        assert not out.exists()
        out.parent.mkdir(exist_ok=True)
        env['OYVYO_HUMAN_ACTIVITY_MODE'] = mode
        env['OYVYO_HUMAN_ACTIVITY_REPORT_DIR'] = str(out)
        with out.with_suffix('.log').open('w') as log:
            process = subprocess.run(['node',str(producer)],env=env,stdout=log,stderr=subprocess.STDOUT)
        report = json.loads((out/'results.json').read_text())
        temp = Path(report['temporaryRoot'])
        assert temp.name.startswith('oyvyo-human-activity-')
        existed = temp.exists()
        deadline = time.monotonic()+10
        while temp.exists():
            seen = subprocess.run(['lsof','-F','p','+D',str(temp)],capture_output=True,text=True)
            if seen.returncode==1 and not seen.stdout.strip() and not seen.stderr.strip():
                shutil.rmtree(temp);break
            assert time.monotonic()<deadline, seen.stdout
            time.sleep(.2)
        receipt = {'round':repetition,'mode':mode,'producerExitCode':process.returncode,'passed':report['passed'],
          'temporaryRoot':str(temp),'existedAfterExit':existed,'removed':not temp.exists(),
          'onlyOwnRoot':True,'noOpenHandlesAtRemoval':True,'cleanShutdown':report.get('cleanShutdown',False),
          'frozenInputsUnchanged':report['frozenInputsUnchanged']}
        receipts.append(receipt)
        (root/'matrix-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n')
        print(json.dumps(receipt),flush=True)
        assert process.returncode==0 and report['passed'] and report['cleanShutdown'] and report['frozenInputsUnchanged'], (mode,report.get('failure'))
