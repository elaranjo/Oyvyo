from pathlib import Path
import json,os,subprocess,shutil
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];receipts=[]
for name in ['before-native','current-1','current-2','current-3']:
 out=r/name;assert not out.exists();env['OYVYO_SHARE_GUARD_PHASE']='before'if name=='before-native'else'current';env['OYVYO_SHARE_GUARD_REPORT_DIR']=str(out)
 with(r/(name+'.log')).open('w')as log:p=subprocess.run(['node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',str(r/'probe_share.cjs')],env=env,stdout=log,stderr=subprocess.STDOUT)
 v=json.loads((out/'results.json').read_text());root=Path(v['temporaryRoot']);assert root.name.startswith('oyvyo-share-guard-')
 handles=subprocess.run(['lsof','-F','p','+D',str(root)],capture_output=True,text=True);assert handles.returncode==1 and not handles.stdout.strip()and not handles.stderr.strip(),handles.stdout
 shutil.rmtree(root);row={'name':name,'exitCode':p.returncode,'passed':v['passed'],'temporaryRoot':str(root),'removedAfterExit':not root.exists(),'noOpenHandlesAtRemoval':True,'frozenInputsUnchanged':v['frozenInputsUnchanged']};receipts.append(row);(r/'process-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(row),flush=True);assert p.returncode==0 and v['passed']and v['frozenInputsUnchanged']
