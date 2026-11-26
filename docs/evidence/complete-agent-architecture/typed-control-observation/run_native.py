from pathlib import Path
import json,os,subprocess,shutil
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];receipts=[]
for n in range(1,4):
 out=r/f'native-{n}';assert not out.exists();env['OYVYO_CONTROL_FACTS_REPORT_DIR']=str(out)
 with(r/f'native-{n}.log').open('w')as log:p=subprocess.run(['node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',str(r/'probe_native.cjs')],env=env,stdout=log,stderr=subprocess.STDOUT)
 v=json.loads((out/'results.json').read_text());root=Path(v['temporaryRoot']);assert root.name.startswith('oyvyo-control-facts-');handles=subprocess.run(['lsof','-F','p','+D',str(root)],capture_output=True,text=True);assert handles.returncode==1 and not handles.stdout.strip()and not handles.stderr.strip();shutil.rmtree(root);row={'trial':n,'exitCode':p.returncode,'passed':v['passed'],'temporaryRootRemovedAfterExit':not root.exists(),'noOpenHandlesAtRemoval':True,'frozenInputsUnchanged':v['frozenInputsUnchanged']};receipts.append(row);(r/'native-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(row),flush=True);assert p.returncode==0 and v['passed']and v['frozenInputsUnchanged']
