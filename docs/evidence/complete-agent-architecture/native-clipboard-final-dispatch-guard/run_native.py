from pathlib import Path
import os,subprocess,json,shutil
r=Path(__file__).resolve().parent;env=os.environ.copy();env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None);receipts=[]
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 out=r/f'{mode}-{n}';assert not out.exists()
 with(r/f'{mode}-{n}.log').open('w')as log:
  child=subprocess.Popen([str(Path('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron').resolve()),'src/scripts/verify_native_clipboard_dispatch_guard.cjs',str(out),mode,str(r/'candidate-input.json'),str(r/'before/dist/tools/native_clipboard_delivery.js')],env=env,stdout=log,stderr=subprocess.STDOUT)
  (r/'running-process.json').write_text(json.dumps({'pid':child.pid,'mode':mode,'round':n}));code=child.wait(timeout=120)
 d=json.loads((out/'results.json').read_text());root=Path(d['temporaryRoot']);assert not any(str(root)in line for line in subprocess.check_output(['ps','-axo','pid=,command='],text=True).splitlines());shutil.rmtree(root);item={'mode':mode,'round':n,'passed':d['passed'],'exitCode':code,'rootRemovedAfterTerminalExit':not root.exists()};receipts.append(item);(r/'native-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(item),flush=True);assert code==0 and d['passed'],d.get('error')
