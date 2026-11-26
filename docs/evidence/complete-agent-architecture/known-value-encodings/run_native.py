from pathlib import Path
import subprocess,os,json,shutil
r=Path(__file__).resolve().parent;env=os.environ.copy();env.pop('ELECTRON_RUN_AS_NODE',None);receipts=[]
for label,old in [('native-before',True),('native-1',False),('native-2',False),('native-3',False)]:
 runenv=env.copy()
 if old:runenv['OYVYO_PREVIOUS_PRIVACY_MODULE']=str(r/'before/dist/security/agent_context_privacy.js')
 else:runenv.pop('OYVYO_PREVIOUS_PRIVACY_MODULE',None)
 out=r/label
 with(r/(label+'.log')).open('w')as log:
  child=subprocess.Popen(['node_modules/.bin/electron','src/scripts/verify_known_value_encodings.cjs',str(out)],env=runenv,stdout=log,stderr=subprocess.STDOUT);code=child.wait(timeout=90)
 d=json.loads((out/'results.json').read_text());root=Path(d['temporaryRoot']);assert root.name.startswith('oyvyo-known-encoding-')and d['cleanupOwnedByParent']
 rows=subprocess.check_output(['ps','-axo','pid=,ppid=,command='],text=True).splitlines();matching=[row for row in rows if str(root)in row];assert not matching,matching
 # Delete only this child's explicitly reported test profile after terminal exit.
 shutil.rmtree(root);d['temporaryRootRemoved']=not root.exists();d['parentCleanup']={'childPid':child.pid,'childExitCode':code,'ownRootProcessesAfterExit':matching,'performedAfterChildExit':True}
 (out/'results.json').write_text(json.dumps(d,indent=2)+'\n')
 receipt={'mode':label,'exitCode':code,'passed':d['passed'],'profileRemoved':d['temporaryRootRemoved'],'cleanupAfterChildExit':True};receipts.append(receipt);(r/'native-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipt),flush=True)
 assert d['temporaryRootRemoved']and code==(1 if old else 0)and d['passed']==(not old)
