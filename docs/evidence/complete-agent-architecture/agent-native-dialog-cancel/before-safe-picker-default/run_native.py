from pathlib import Path
import os,subprocess,json,shutil,hashlib,sys
r=Path(__file__).resolve().parent;trialname=sys.argv[1];assert trialname=='trial-2';env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['OYVYO_SIDECAR_PATH']=str(Path('target/release/oyvyo-agent').resolve());env['OYVYO_PDF_TASK_REPORT_DIR']=str(r/trialname);assert not (r/trialname).exists()
f=json.loads((r/'frozen-before.json').read_text());assert all(hashlib.sha256(Path(p).read_bytes()).hexdigest()==h for p,h in f['compiledSha256'].items())
with(r/(trialname+'.log')).open('w')as log:
 p=subprocess.Popen(['node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',str(r/'probe_chat_dialog.cjs')],env=env,stdout=log,stderr=subprocess.STDOUT)
 (r/(trialname+'-process.json')).write_text(json.dumps({'pid':p.pid,'script':str(r/'probe_chat_dialog.cjs')})+'\n');code=p.wait()
trial=r/trialname;v=json.loads((trial/'results.json').read_text())if(trial/'results.json').exists()else{};root=Path(v.get('temporaryRoot','/tmp/not-a-valid-root'));removed=False
if v:
 assert root.name.startswith('oyvyo-native-chat-');handles=subprocess.run(['lsof','-F','p','+D',str(root)],capture_output=True,text=True);assert handles.returncode==1 and not handles.stdout.strip()and not handles.stderr.strip(),handles.stdout;shutil.rmtree(root);removed=not root.exists()
(r/(trialname+'-process-receipt.json')).write_text(json.dumps({'pid':p.pid,'exitCode':code,'passed':v.get('passed',False),'temporaryRootRemovedAfterExit':removed,'noOpenHandlesAtRemoval':removed,'frozenInputsUnchanged':v.get('frozenInputsUnchanged',False)},indent=2)+'\n');assert code==0 and v.get('passed')and removed
