from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent;base=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=Path('docs/evidence/complete-agent-architecture/candidate-provenance/validation.json');old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,b in [('src/core/rust_sidecar_client.ts','sdk-before.ts'),('src/tests/rust_sidecar_client.test.ts','sdk-tests-before.ts')]:assert sha(root/b)==old['sourceSha256'][p]
assert sha(root/'sdk-before.js')==old['compiledSha256']['dist/core/rust_sidecar_client.js']
assert sha(root/'baseline-audit-before.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
for p,h in old['sourceSha256'].items():
 if (p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p not in ['src/core/rust_sidecar_client.ts','src/tests/rust_sidecar_client.test.ts']:assert sha(p)==h,p
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
for label,backup in [('before','sdk-before.js'),('after-development','sdk-explicit-clear-only.js')]:
 r=read(root/label/'results.json');assert not r['passed']and len(r['cases'])==4 and all(x['retainedWithOwner']and not x['retiredWhilePending']and x['stillPending']for x in r['cases']);assert sha(root/backup)==r['frozenSha256']['dist/core/rust_sidecar_client.js']
frozen=read(root/'matrix-frozen-before.json')
for p,h in frozen.items():assert sha(p)==h,p
receipts=read(root/'matrix-receipts.json');assert len(receipts)==6
for row in receipts:
 assert row['producerExitCode']==0 and row['passed']
 if row['mode']=='gc':
  r=read(root/f"gc-final-{row['round']}"/'results.json');assert r['passed']and r['actualV8Gc']and not r['actualRustOrModelOrBrowser']and not r['rssOrPrimitiveStringCollectionMeasured']and r['frozenInputsUnchanged']
  assert all(x['retainedWithOwner']and x['retiredWhilePending']and x['stillPending']and x['terminalCleanupConfirmed']for x in r['cases'])
  for p,h in r['frozenSha256'].items():assert sha(p)==h,p
 else:
  r=read(root/f"native-{row['round']}"/'results.json');assert r['passed']and r['completed']and r['emergencyWorkerCleanup']==0 and r['actualSdkNativeWorkers']and not r['actualBrowserOrChatUi']
  assert r['sdkSha256']==sha('dist/core/rust_sidecar_client.js')and r['candidateSha256']==old['candidateSha256']and r['shutdown']['graceful']and r['shutdown']['sidecarExitCode']==0
  assert row['proxyRequests']==0 and row['removed']and row['noOpenHandlesAtRemoval']and not Path(row['temporaryRoot']).exists()
  assert not any(op in ['model_download','model_download_start']for op in r['operations'])
log=(root/'typescript-final.log').read_text();assert re.search(r'Test Files\s+225 passed',log)and re.search(r'Tests\s+4277 passed',log)
assert '988 passed'in(root/'sdk-tests-final.log').read_text()
assert '1 failed'in(root/'typescript.log').read_text()and 'Source snapshot changed'in(root/'audit.log').read_text()
for p in ['build-final.log','typecheck.log','lint.log','syntax.log','diff.log']:assert not(root/p).read_text().strip(),p
assert 'not-attested'in(root/'audit-final.log').read_text()and 'is valid'in(root/'openspec.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
tasks=(base/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==31 and re.search(r'^- \[ \] 4\.7 ',tasks,re.M)
new=['src/scripts/verify_sdk_wire_payload_retirement.cjs',str(base/'sdk-wire-payload-retirement-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'4.7 partial: retire SDK-owned original request object after serialized handoff without retaining it in a suspended admission activation; preserve async rejection, wire/caller data, cancellation receipts and response-before-drain.',
 'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'checks':{'typescript':{'passed':4277,'files':225,'newCases':5,'fresh':True},'sdkTargeted':{'passed':988,'fresh':True},'typecheck':'passed','buildTs':'passed','lint':{'scope':'SDK, SDK tests and new probe','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed',
 'v8Reachability':{'oldCompiledCasesFailed':4,'intermediateClearOnlyCasesFailed':4,'finalProcesses':3,'casesPerProcess':4,'explicitOwnerPositiveControl':True,'originalObjectCollectedWhileRequestPending':True,'transportAndReplyFixtures':True,'rssOrPrimitiveStringCollectionMeasured':False},
 'nativeRegression':{'processes':3,'actualQwen05BShowuiRustSdk':True,'cancellationReuseTaskIsolationForcedUnloadShutdown':True,'allExit0':True,'emergencyCleanup':0,'modelPinsBeforeAndAfter':True,'proxyRequests':0,'downloadOperations':0,'onlyOwnTemporaryDataRemoved':True,'noBrowserUiQualityOrPackageAcceptance':True},
 'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
 'candidateSha256':sha('target/release/oyvyo-agent'),'compiledSha256':{p:sha(p)for p in old['compiledSha256']},'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
 'limitations':['31/55,24open,18/32/13,124scenarios/63criteria,not-attested.4.7 remains open; this is SDK object ownership/reachability, not complete global buffers/workers/lifecycle/resource acceptance.',
 'No measurement of primitive string/base64 collection, pipe buffers, upper caller retention, arenas or RSS. Component transport/status/terminal replies are fixtures. Real model smoke does not prove semantic/visual accuracy, provider, browser/UI delivery or installed distribution.',
 'The clear-only intermediate fix failed; synchronous admission/narrow continuation passed on this V8/host. No exhaustive attribution of all internal V8 retainers or universal GC scheduling guarantee.',
 'First full suite failed only stale audit metadata after source/test line movement. Both were remapped using preserved originals; final full suite passed without weaker behavior tests.',
 'User confirms continue on Mac, no Windows/Linux hosts or authorized real multimodal evaluator. Preserve unavailable gates. No model download/replacement, account/cloud, signing/publication or commit; prior intervention counterexamples remain unresolved.'],
 'evidenceSha256':{str(p):sha(p)for p in root.rglob('*')if p.is_file()and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
