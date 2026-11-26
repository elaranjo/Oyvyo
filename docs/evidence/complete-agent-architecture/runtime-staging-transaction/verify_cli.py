from pathlib import Path
import json,hashlib,tempfile,os,subprocess,shutil
r=Path(__file__).resolve().parent;own=Path(tempfile.mkdtemp(prefix='oyvyo-runtime-publication-'));(r/'paths.json').write_text(json.dumps({'ownedRoot':str(own),'nativeInference':False},indent=2)+'\n')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
def tree(d):return{str(p.relative_to(d)):sha(p)for p in d.rglob('*')if p.is_file()}
files=['src/scripts/runtime_staging_transaction.cjs','src/scripts/stage_onnx_runtime.cjs','src/scripts/stage_vision_runtime.cjs','src/scripts/runtime_binary_preflight.cjs'];frozen={p:sha(Path(p))for p in files};(r/'sources-before.json').write_text(json.dumps(frozen,indent=2)+'\n');active={p:tree(Path(p))for p in ['build-resources/llama-runtime','build-resources/onnxruntime']};(r/'active-resources-before.json').write_text(json.dumps(active,indent=2)+'\n');e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH'];rows=[]
for label in ['before','after']:
 case=own/label;case.mkdir();shutil.copytree('build-resources/onnxruntime',case/'onnxruntime');before=tree(case/'onnxruntime');cfg=e.copy();cfg['OYVYO_STAGING_BASELINE']='1'if label=='before'else'0'
 with(r/('fault-'+label+'.log')).open('w')as log:p=subprocess.run(['node',str(r/'fault_child.cjs'),'darwin','arm64',str(case)],env=cfg,stdout=log,stderr=subprocess.STDOUT)
 receipt=json.loads((case/'fault-receipt.json').read_text());assert p.returncode==1 and receipt['renameFaultInjected']
 preserved=(case/'onnxruntime').exists()and tree(case/'onnxruntime')==before;assert preserved==(label=='after')
 rows.append({'label':label,'exitCode':p.returncode,'renameFaultInjected':True,'faultIsFixture':True,'actualOnnxPayloadAndPreviousRuntime':True,'previousBytesPreserved':preserved,'remainingEntries':sorted(p.name for p in case.iterdir())});print(json.dumps(rows[-1]),flush=True)
positive=own/'positive';rounds=[]
for i in [1,2]:
 for script in ['stage_vision_runtime.cjs','stage_onnx_runtime.cjs']:
  with(r/(f'positive-{i}-{script}.log')).open('w')as log:p=subprocess.run(['node','src/scripts/'+script,'darwin','arm64',str(positive)],env=e,stdout=log,stderr=subprocess.STDOUT)
  assert p.returncode==0,(i,script)
 snapshot=tree(positive);rounds.append(snapshot);assert sorted(x.name for x in positive.iterdir())==['llama-runtime','onnxruntime'];print(json.dumps({'positiveRound':i,'exit0':True,'noTransactionsOrLeasesRemain':True}),flush=True)
assert rounds[0]==rounds[1]
for p,expected in active.items():assert tree(Path(p))==expected,p
for p,h in frozen.items():assert sha(Path(p))==h,p
(r/'cli-results.json').write_text(json.dumps({'passed':True,'faultRuns':rows,'positiveRounds':2,'positiveCommands':4,'identicalPublishedBytes':True,'activeResourcesUnchanged':True,'currentNoLeftoverTransactionOrLease':True,'nativeInference':False,'foreignExecution':False,'acceptance':'not-attested','ownedRoot':str(own),'positiveContentSha256':rounds[1]},indent=2)+'\n')
