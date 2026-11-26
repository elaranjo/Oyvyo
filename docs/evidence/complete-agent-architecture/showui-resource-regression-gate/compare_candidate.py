from pathlib import Path
import json,hashlib,subprocess,os
r=Path(__file__).resolve().parent;out=r/'candidate';read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());assert sha(r/'policy.json')==read(r/'policy-before-candidate.json')['policySha256'];assert all(sha(p)==h for p,h in f['compiledSha256'].items())
assert len(read(r/'processes.json'))==3 and all(p['passed']and p['exitCode']==0 for p in read(r/'processes.json'))
for n in range(1,4):
 d=read(out/f'round-{n}/results.json');assert d['passed']and d['normalNativeExit']and d['profileRemovedAfterExit']and not d['remainingOwnedPids']and d['frozenInputsUnchanged'];assert all(sha(p)==h for p,h in d['frozenSha256'].items())
pins=read(Path(f['previousValidation']).parent/'artifacts-after.json');models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models');assert all(sha(models/p)==h for p,h in pins['modelPins'].items());assert all(sha(p)==h for p,h in pins['runtimeSha256'].items());(out/'artifacts-after.json').write_text(json.dumps(pins,indent=2)+'\n')
env={'system':subprocess.check_output(['sw_vers','-productName'],text=True).strip(),'version':subprocess.check_output(['sw_vers','-productVersion'],text=True).strip(),'build':subprocess.check_output(['sw_vers','-buildVersion'],text=True).strip(),'architecture':subprocess.check_output(['uname','-m'],text=True).strip(),'runtimeAndCandidateIdentity':'Each results.json frozenSha256; compiled map frozen-before.json; current installed model hashes artifacts-after.json','backgroundAppsAndOsCacheControlled':False};(out/'environment.json').write_text(json.dumps(env,indent=2)+'\n')
v=dict(schemaVersion=1,acceptance='not-attested',completedThisIncrement=[],scope='Local component measurement dataset;not goal completion or release evidence',compiledSha256=f['compiledSha256'],evidenceSha256={str(p):sha(p)for p in sorted(out.rglob('*'))if p.is_file()and p.name!='validation.json'});(out/'validation.json').write_text(json.dumps(v,indent=2)+'\n');assert not(r/'candidate-comparison.json').exists()
node='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin/node';policy=read(r/'policy.json');code=subprocess.call([node,'src/scripts/showui_resource_gate.cjs','compare',str(Path(f['previousValidation']).parent),f['previousValidationSha256'],str(out),sha(out/'validation.json'),str(r/'policy.json'),str(r/'candidate-comparison.json')]);result=read(r/'candidate-comparison.json');assert result['status']in ['within-baseline','regression'];assert result['releaseAcceptance']==False and result['replayOnly']==False;assert(code==0)==(result['status']=='within-baseline');print(json.dumps({'status':result['status'],'regressions':result['regressions'],'policyUnchanged':sha(r/'policy.json')==read(r/'policy-before-candidate.json')['policySha256']}))
