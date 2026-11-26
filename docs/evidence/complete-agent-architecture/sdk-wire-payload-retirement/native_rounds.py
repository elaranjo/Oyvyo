from pathlib import Path
import os,subprocess,json,hashlib,tempfile,shutil,threading,http.server,time
root=Path(__file__).resolve().parent;sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();model=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models')
pins={'qwen2.5-0.5b-instruct-q4_k_m.gguf':'74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db','showui-2b-q4_k_m.gguf':'b0b54bed46b8ff5aa242d5006fd38aec06adf262ac762f51f067e5526096e34c','mmproj-Qwen2-VL-2B-Instruct-f16.gguf':'ecb20cabcdd8dbc277de06bd6eb980aeb2adfaaba9f199a434e328d205675d03'}
for name,h in pins.items():assert sha(model/name)==h,name
files=['src/core/rust_sidecar_client.ts','dist/core/rust_sidecar_client.js','src/scripts/verify_sdk_wire_payload_retirement.cjs','src/scripts/verify_local_model_cancellation.cjs','dist/ai/embedded_models.js','target/release/oyvyo-agent','build-resources/llama-runtime/llama-server','build-resources/llama-runtime/oyvyo-runtime-manifest.json']+[str(model/name)for name in pins]
frozen={p:sha(p)for p in files};(root/'matrix-frozen-before.json').write_text(json.dumps(frozen,indent=2)+'\n')
e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH'];receipts=[]
for i in range(1,4):
 dest=root/f'gc-final-{i}';cfg=e.copy();cfg['OYVYO_SDK_RETIREMENT_DIR']=str(dest)
 with dest.with_suffix('.log').open('w')as log:p=subprocess.run(['node','--expose-gc','src/scripts/verify_sdk_wire_payload_retirement.cjs'],env=cfg,stdout=log,stderr=subprocess.STDOUT)
 report=json.loads((dest/'results.json').read_text());assert p.returncode==0 and report['passed']and len(report['cases'])==4;receipts.append({'mode':'gc','round':i,'producerExitCode':p.returncode,'passed':True})
count=[0]
class Reject(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_CONNECT(self):count[0]+=1;self.send_error(502)
 def do_GET(self):count[0]+=1;self.send_error(502)
 def do_POST(self):count[0]+=1;self.send_error(502)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Reject);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();proxy='http://127.0.0.1:'+str(server.server_address[1])
try:
 for i in range(1,4):
  dest=root/f'native-{i}';own=Path(tempfile.mkdtemp(prefix='oyvyo-sdk-wire-native-'));cfg=e.copy();cfg.update(OYVYO_SIDECAR_PATH=str(Path('target/release/oyvyo-agent').resolve()),OYVYO_MODELS_DIR=str(model),OYVYO_LLAMA_SERVER=str(Path('build-resources/llama-runtime/llama-server').resolve()),OYVYO_LOCAL_CANCEL_REPORT_DIR=str(dest),TMPDIR=str(own),HTTP_PROXY=proxy,HTTPS_PROXY=proxy,ALL_PROXY=proxy,NO_PROXY='127.0.0.1,localhost,::1')
  with dest.with_suffix('.log').open('w')as log:p=subprocess.run(['node','src/scripts/verify_local_model_cancellation.cjs'],env=cfg,stdout=log,stderr=subprocess.STDOUT)
  report=json.loads((dest/'results.json').read_text());assert p.returncode==0 and report['passed']and report['emergencyWorkerCleanup']==0,(i,report.get('error'));assert report['sdkSha256']==frozen['dist/core/rust_sidecar_client.js']and report['candidateSha256']==frozen['target/release/oyvyo-agent'];assert not any(op in ['model_download','model_download_start']for op in report['operations'])and count[0]==0
  handles=subprocess.run(['lsof','-F','p','+D',str(own)],capture_output=True,text=True);assert handles.returncode==1 and not handles.stdout.strip()and not handles.stderr.strip();shutil.rmtree(own);assert not own.exists();receipts.append({'mode':'real-local-models','round':i,'producerExitCode':p.returncode,'passed':True,'emergencyCleanup':0,'proxyRequests':count[0],'temporaryRoot':str(own),'removed':True,'noOpenHandlesAtRemoval':True});(root/'matrix-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipts[-1]),flush=True)
finally:server.shutdown();server.server_close();thread.join()
assert all(sha(p)==h for p,h in frozen.items());(root/'matrix-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps({'gcProcesses':3,'gcCases':12,'realQwen05BShowuiProcesses':3,'proxyRequests':count[0],'frozenInputsUnchanged':True,'passed':True}))
