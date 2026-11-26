from pathlib import Path
import json,os,subprocess,hashlib
r=Path(__file__).resolve().parent;paths=json.loads((r/'paths-fixed.json').read_text());bundle=Path(paths['packageOutput'])/'mac-arm64/Oyvyo.app'
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
frozen={p:sha(p)for p in ['src/scripts/smoke_packaged_agent_runtime.cjs','src/scripts/verify_packaged_resources.cjs','src/scripts/smoke_packaged_llama.cjs','dist/core/rust_sidecar_client.js','dist/ui/bundle.js','dist/ui/bundle.css','dist/main.js','target/release/oyvyo-agent']};(r/'rounds-fixed-frozen-before.json').write_text(json.dumps(frozen,indent=2)+'\n')
e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH'];receipts=[]
for i in range(1,4):
 out=r/f'native-fixed-{i}'
 with(r/f'native-fixed-{i}.log').open('w')as log:p=subprocess.run(['node','src/scripts/smoke_packaged_agent_runtime.cjs',str(bundle),'/Users/ernanelaranjo/Library/Application Support/oyvyo/models',str(out)],env=e,stdout=log,stderr=subprocess.STDOUT)
 d=json.loads((out/'results.json').read_text());row={'round':i,'exitCode':p.returncode,'passed':d.get('passed'),'temporaryRootRemoved':d.get('temporaryRootRemoved'),'mainExitCode':d.get('mainExitCode'),'componentExitCode':d.get('componentExitCode')};receipts.append(row);(r/'rounds-fixed-receipts.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(row),flush=True)
 assert p.returncode==0 and d['passed']and d['temporaryRootRemoved']and d['mainExitCode']==0 and d['componentExitCode']==0 and not d.get('forcedAppCleanup')
 assert d['mainOwnedQwenInference']and d['visibleChat']and d['showuiPoint']and d['layaDecision']['answers']['status']['choice']=='ready'
 assert abs(d['layaDecision']['answers']['status']['probabilities']['ready']-.8081)<.0002 and abs(d['layaDecision']['answers']['obstacle']['probabilities']['none']-.6471)<.0002
 assert not d['ownProcessesRemaining']and d['frozenResourcesAndSourceWeightsUnchanged']
 for p,h in frozen.items():assert sha(p)==h,p
# Freeze/compare the whole app, not just its resource directory.
old=json.loads((r/'bundle-fixed-before.json').read_text());current={}
for p in sorted(bundle.rglob('*')):
 if p.is_symlink():current[str(p.relative_to(bundle))]={'type':'symlink','target':p.readlink().as_posix()}
 elif p.is_file():current[str(p.relative_to(bundle))]={'type':'file','size':p.stat().st_size,'sha256':sha(p)}
assert current==old['inventory'];(r/'bundle-fixed-after.json').write_text(json.dumps({'bundle':str(bundle),'inventory':current,'inventorySha256':old['inventorySha256'],'unsigned':True,'acceptance':'not-attested'},indent=2)+'\n')
print(json.dumps({'processes':3,'mainAndComponentExit0':True,'entireBundleUnchanged':True,'notSignedOrCleanOsOrMainVisionAcceptance':True}),flush=True)
