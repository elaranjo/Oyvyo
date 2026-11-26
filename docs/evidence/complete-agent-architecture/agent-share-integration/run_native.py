from pathlib import Path
import json,subprocess,os,sys,shutil
r=Path(__file__).resolve().parent;env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env.pop('ELECTRON_RUN_AS_NODE',None);env.pop('NODE_OPTIONS',None)
electron=Path('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron').resolve();modes=sys.argv[1:]or['closed','denied','cancel'];receipts=[]
for mode in modes:
 for n in range(1,4):
  out=r/f'{mode}-{n}';assert not out.exists()
  with(r/f'{mode}-{n}.log').open('w')as log:
   child=subprocess.Popen([str(electron),'src/scripts/smoke_native_share_task_chat.cjs',str(out),mode,str(r/'candidate-input.json')],env=env,stdout=log,stderr=subprocess.STDOUT)
   (r/'running-process.json').write_text(json.dumps({'pid':child.pid,'mode':mode,'round':n}))
   code=child.wait(timeout=120)
  d=json.loads((out/'results.json').read_text());root=Path(d['temporaryRoot']);rows=subprocess.check_output(['ps','-axo','pid=,ppid=,command='],text=True).splitlines();alive=[line for line in rows if str(root)in line];assert not alive,alive
  shutil.rmtree(root);removed=not root.exists();receipt={'mode':mode,'round':n,'exitCode':code,'passed':d['passed'],'rootRemovedAfterTerminalExit':removed};receipts.append(receipt);(r/'native-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipt),flush=True);assert code==0 and d['passed']and removed,d.get('error')
