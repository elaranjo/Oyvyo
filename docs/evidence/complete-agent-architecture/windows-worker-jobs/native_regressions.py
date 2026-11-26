from pathlib import Path
import json,os,subprocess,hashlib,re,tempfile,shutil
out=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
text=(out/'rust-full.log').read_text();test=re.search(r'Running unittests src/main.rs \(([^)]+)\)',text).group(1)
model=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models/qwen2.5-0.5b-instruct-q4_k_m.gguf')
assert sha(model)=='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
files=[test,'target/release/oyvyo-agent','src/scripts/smoke_chat_shared_readiness.cjs','dist/ai/embedded_models.js','dist/main/chat.js','dist/core/rust_sidecar_client.js','build-resources/llama-runtime/llama-server','build-resources/llama-runtime/oyvyo-runtime-manifest.json',str(model)]
frozen={p:sha(p) for p in files};(out/'native-frozen-before-run.json').write_text(json.dumps(frozen,indent=2)+'\n')
reports=[]
for i in range(1,4):
 with (out/f'worker-groups-{i}.log').open('w') as f:p=subprocess.run([test,'worker_process::','--test-threads=1'],stdout=f,stderr=subprocess.STDOUT)
 assert p.returncode==0 and '11 passed; 0 failed; 0 ignored' in (out/f'worker-groups-{i}.log').read_text()
 own=Path(tempfile.mkdtemp(prefix='oyvyo-win-worker-regression-'))
 dest=out/f'readiness-{i}';env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH']
 env.update(OYVYO_SIDECAR_PATH=str(Path('target/release/oyvyo-agent').resolve()),OYVYO_MODELS_DIR=str(model.parent),OYVYO_LLAMA_SERVER=str(Path('build-resources/llama-runtime/llama-server').resolve()),OYVYO_READINESS_REPORT_DIR=str(dest),TMPDIR=str(own))
 with (out/f'readiness-{i}.log').open('w') as f:p=subprocess.run(['node_modules/.bin/electron','src/scripts/smoke_chat_shared_readiness.cjs'],env=env,stdout=f,stderr=subprocess.STDOUT)
 result=json.loads((dest/'results.json').read_text())
 assert p.returncode==0 and result['passed'] and result['emergencyCleanup']==0
 assert result['candidateSha256']==frozen['target/release/oyvyo-agent']
 shutil.rmtree(own)
 reports.append({'round':i,'producerExitCode':p.returncode,'passed':True,'ownTemporaryRoot':str(own),'removedAfterProducerExit':not own.exists()})
result={'passed':True,'rounds':reports,'frozenInputsUnchanged':all(sha(p)==h for p,h in frozen.items()),'actualMacOsProcesses':True,'nativeWindowsExecution':False,'controlledChatIntentAndShell':True,'actualQwen05B':True,'holdoutQuality':False,'fullRenderedProductUi':False}
assert result['frozenInputsUnchanged'];(out/'native-regressions.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
