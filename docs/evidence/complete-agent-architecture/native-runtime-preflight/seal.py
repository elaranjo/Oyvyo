from pathlib import Path
import json,hashlib,re,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'macos-packaged-agent-runtime/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
backups={'src/scripts/verify_packaged_resources.cjs':'verifier-before.cjs','src/scripts/stage_vision_runtime.cjs':'vision-stager-before.cjs','src/scripts/stage_onnx_runtime.cjs':'onnx-stager-before.cjs'}
for p,n in backups.items():assert sha(r/n)==old['sourceSha256'][p],p
assert sha(r/'baseline-audit-before.json')==old['sourceSha256'][str(b/'baseline-audit.json')]
for p,h in old['sourceSha256'].items():
 if(p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p not in backups:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
for p,h in read(r/'sources-before-final.json').items():assert sha(p)==h,p
receipts=read(r/'staging-receipts-final.json');assert len(receipts)==6 and all(x['exitCode']==0 for x in receipts)
for p,h in read(r/'mac-resources-before-final.json').items():assert sha(p)==h,p
cleanup=read(r/'cleanup.json');assert len(cleanup)==2 and all(x['removed']and x['noOpenHandlesBeforeRemoval']and not Path(x['stagingRoot']).exists()for x in cleanup)
contents=read(r/'staged-content-sha256.json')
for target in ['darwin-arm64','linux-x64','win32-x64']:
 for component in ['llama-runtime','onnxruntime']:
  initial=r/'manifests-initial'/target/(component+'.json');final=r/'manifests-final'/target/(component+'.json');assert sha(initial)==sha(final)
  m=read(final);assert m['runtime']in ['llama.cpp','onnxruntime']
  assert m.get('release',m.get('version'))in ['b11800','1.30.0']
  for f,pin in m['files'].items():assert contents[target+'/'+component+'/'+f]==pin['sha256']
report=read(r/'inspection-final.json');assert not report['actualForeignExecution']and report['acceptance']=='not-attested'
assert [len(x['artifacts'])for x in report['targets']]==[21,40,31]
assert report['targets'][2]['microsoftDependencies']==['MSVCP140.dll','MSVCP140_1.dll','MSVCP140_ATOMIC_WAIT.dll','VCRUNTIME140.dll','VCRUNTIME140_1.dll']
integration=read(r/'integration.json');assert integration['passed']and integration['windowsSidecarIsSyntheticHeader']and integration['actualPinnedWindowsRuntimeFiles']and integration['noForeignExecution']and integration['beforeExit']==0 and integration['afterExit']==1 and integration['wrongArchitectureExit']==1 and integration['macSameExistingBundleExit']==0
assert 'requires external Microsoft C++ runtime'in(r/'negative-after.log').read_text()and 'architecture mismatch'in(r/'negative-architecture.log').read_text()
assert '18 passed'in(r/'targeted-final.log').read_text()
log=(r/'typescript.log').read_text();assert re.search(r'Test Files\s+226 passed',log)and re.search(r'Tests\s+4311 passed',log)
for f in ['lint.log','syntax.log','diff.log']:assert not(r/f).read_text().strip(),f
assert 'tsc --noEmit'in(r/'typecheck.log').read_text()and 'error TS'not in(r/'typecheck.log').read_text()
assert 'is valid'in(r/'openspec.log').read_text()and 'not-attested'in(r/'audit.log').read_text()
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
a=read(b/'baseline-audit.json');assert a['counts']=={'implemented':18,'partial':32,'unproved':13}
t=(b/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',t,re.M))==32 and re.search(r'^- \[ \] 10\.1 ',t,re.M)and re.search(r'^- \[ \] 11\.2 ',t,re.M)
new=['src/scripts/runtime_binary_preflight.cjs','src/tests/runtime_binary_preflight.test.ts',str(b/'native-runtime-preflight-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'10.1/11.2 partial: isolated target staging, bounded ABI/import inspection and missing direct Microsoft C++ dependency rejection; no foreign execution or native loader/installation acceptance.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
'checks':{'typescript':{'passed':4311,'files':226,'newCases':18,'fresh':True},'typecheck':'passed','lint':{'scope':'preflight, verifier, two stagers and tests','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','actualPinnedArtifacts':{'stagingCommands':6,'targets':['darwin-arm64','linux-x64','win32-x64'],'binaryHeaders':92,'integrityLicensesAndArchitectureVerified':True,'twoIsolatedMatricesIdentical':True,'activeMacRuntimeBytesUnchanged':True,'ownStagingAndNegativeFixtureRemoved':True,'foreignBinaryExecution':False},'integration':integration,'missingWindowsCppDependencies':report['targets'][2]['microsoftDependencies'],'nativeMacModelProof':{'fresh':False,'same80CompiledModulesAndBinary':True,'previousThreeRoundPackageProofInherited':True,'currentStrongerStaticVerifierOnSameBundle':'passed'},'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
'candidateSha256':old['candidateSha256'],'compiledSha256':old['compiledSha256'],'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
'limitations':['32/55,23open,18/32/13,124scenarios/63criteria,not-attested. No task promoted;10.1 and11.2 remain open.','ABI/hash/static direct MSVC import checks do not prove exports, transitive/delay-loaded dependencies, DLL search behavior, signatures/licenses of future additional DLLs, OS ABI/CPU capability or native inference/install. A present matching header alone is not an accepted C++ distribution.','ONNX and llama Windows require5MSVC DLLs not currently staged; no new C++ source/version/license/deployment was selected or downloaded. The guard blocks the current missing dependency rather than claiming Windows readiness. Official deployment/redistribution sources linked in contract.','Windows negative package has a synthetic sidecar header with actual fixed runtime artifacts. It establishes old/new preflight behavior only. Mac positive uses the unchanged actual prior bundle, without renewed inference. Foreign targets were inspected onMac and not executed.','Stagers preserve default paths and add an optional isolated parent; full atomic activation/rollback/concurrency and all resource/platform/quality gates remain pending. Official pinned runtime archives/licenses were downloaded for inspection; no model download/replacement, account/cloud, signing/publication or commit. User confirms noWindows/Linux hosts or authorized real multimodal evaluator.'],
'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
