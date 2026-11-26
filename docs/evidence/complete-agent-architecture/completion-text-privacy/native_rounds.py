from pathlib import Path
import os,subprocess,json,hashlib,tempfile,shutil,threading,http.server,time
root=Path(__file__).resolve().parent/'rounds-final';root.mkdir(exist_ok=True)
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
files=['src/core/browser_task_runtime.ts','src/tests/browser_task_runtime.test.ts','src/scripts/smoke_ordinary_completion_delivery.cjs','dist/core/browser_task_runtime.js','dist/core/rust_sidecar_client.js','dist/preload.js','target/release/oyvyo-agent','dist/ui/bundle.css']
frozen={p:sha(p)for p in files};(root/'matrix-frozen-before.json').write_text(json.dumps(frozen,indent=2)+'\n')
e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH'];receipts=[];count=[0]
class Reject(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_CONNECT(self):count[0]+=1;self.send_error(502)
 def do_GET(self):count[0]+=1;self.send_error(502)
 def do_POST(self):count[0]+=1;self.send_error(502)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Reject);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();proxy='http://127.0.0.1:'+str(server.server_address[1])
try:
 for mode in ['answer','explanation','pending-requirement','redacted-answer','uncertain-quote','finish-control']:
  for i in range(1,4):
   dest=root/f'{mode}-{i}';own=Path(tempfile.mkdtemp(prefix='oyvyo-completion-privacy-'));cfg=e.copy();cfg.update(OYVYO_SIDECAR_PATH=str(Path('target/release/oyvyo-agent').resolve()),OYVYO_MODELS_DIR='/Users/ernanelaranjo/Library/Application Support/oyvyo/models',OYVYO_LLAMA_SERVER=str(Path('build-resources/llama-runtime/llama-server').resolve()),OYVYO_ORDINARY_PRIVACY_MODE=''if mode=='finish-control'else mode,OYVYO_ORDINARY_FINISH_REPLY='1',OYVYO_ORDINARY_DELIVERY_REPORT_DIR=str(dest),TMPDIR=str(own),HTTP_PROXY=proxy,HTTPS_PROXY=proxy,ALL_PROXY=proxy,NO_PROXY='127.0.0.1,localhost,::1')
   with dest.with_suffix('.log').open('w')as log:p=subprocess.run(['node_modules/.bin/electron','src/scripts/smoke_ordinary_completion_delivery.cjs'],env=cfg,stdout=log,stderr=subprocess.STDOUT)
   assert p.returncode==0,(mode,i,p.returncode)
   report=json.loads((dest/'results.json').read_text());assert report['passed']and report['actualPreloadDeliveryAck']and report['physicalInputs'if mode!='finish-control'else'physicalInputs']==0
   assert report['scriptSha256']==frozen['src/scripts/smoke_ordinary_completion_delivery.cjs']and report['compiledSha256']['dist/preload.js']==frozen['dist/preload.js']
   assert count[0]==0
   handles=subprocess.run(['lsof','-F','p','+D',str(own)],capture_output=True,text=True);assert handles.returncode==1 and not handles.stdout.strip()and not handles.stderr.strip()
   shutil.rmtree(own);assert not own.exists()
   receipts.append({'mode':mode,'round':i,'producerExitCode':p.returncode,'passed':True,'proxyRequests':count[0],'temporaryRoot':str(own),'removed':True,'noOpenHandlesAtRemoval':True});(root/'matrix-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipts[-1]),flush=True)
finally:server.shutdown();server.server_close();thread.join()
assert all(sha(p)==h for p,h in frozen.items());print(json.dumps({'processes':18,'allExit0':True,'proxyRequests':count[0],'frozenInputsUnchanged':True,'actualModelInference':False,'acceptance':'not-attested'}))
