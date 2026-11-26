from pathlib import Path
import json,hashlib,tempfile,subprocess,os
r=Path(__file__).resolve().parent;own=Path(tempfile.mkdtemp(prefix='oyvyo-runtime-target-inspection-'));(r/'paths-final.json').write_text(json.dumps({'stagingRoot':str(own),'nativeExecution':False,'acceptance':'not-attested'},indent=2)+'\n')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
frozen={p:sha(p)for p in ['src/scripts/stage_vision_runtime.cjs','src/scripts/stage_onnx_runtime.cjs','src/scripts/runtime_binary_preflight.cjs','src/scripts/verify_packaged_resources.cjs']};(r/'sources-before-final.json').write_text(json.dumps(frozen,indent=2)+'\n')
original={str(p):sha(p)for d in ['build-resources/llama-runtime','build-resources/onnxruntime']for p in Path(d).rglob('*')if p.is_file()};(r/'mac-resources-before-final.json').write_text(json.dumps(original,indent=2)+'\n');receipts=[];e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH']
for platform,arch in [('darwin','arm64'),('linux','x64'),('win32','x64')]:
 target=own/(platform+'-'+arch)
 for script in ['stage_vision_runtime.cjs','stage_onnx_runtime.cjs']:
  name=platform+'-'+script
  with(r/(name+'-final.log')).open('w')as log:p=subprocess.run(['node','src/scripts/'+script,platform,arch,str(target)],env=e,stdout=log,stderr=subprocess.STDOUT)
  receipts.append({'target':platform+'-'+arch,'script':script,'exitCode':p.returncode});(r/'staging-receipts-final.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipts[-1]),flush=True);assert p.returncode==0
assert all(sha(p)==h for p,h in original.items());print('All three targets staged without changing active Mac resources; no foreign execution',flush=True)

assert all(sha(p)==h for p,h in frozen.items())
