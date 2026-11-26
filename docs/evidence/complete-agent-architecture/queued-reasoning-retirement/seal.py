from pathlib import Path
import json, hashlib, re, datetime
root=Path('docs/evidence/complete-agent-architecture/queued-reasoning-retirement')
base=Path('openspec/changes/complete-agent-architecture')
prior=Path('docs/evidence/complete-agent-architecture/laya-ort-termination/validation.json')
read=lambda p:json.loads(Path(p).read_text())
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['src/ai/embedded_models.ts','src/tests/embedded_models.test.ts']+[str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h)
assert compiled==['dist/ai/embedded_models.js'],compiled
assert sha(root/'embedded-before.ts')==old['sourceSha256']['src/ai/embedded_models.ts']
assert sha(root/'embedded-before.js')==old['compiledSha256']['dist/ai/embedded_models.js']
assert sha(root/'previous-baseline-audit.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
before=read(root/'before/results.json')
assert not before['passed'] and before['onlyFreshCallDispatched'] and len(before['cases'])==2
assert all(c['retainedBefore'] and not c['releasedAfter'] and c['rpcCount']==1 for c in before['cases'])
assert before['frozenSha256'][str(root/'embedded-before.js')]==sha(root/'embedded-before.js')
for i in range(1,4):
 r=read(root/f'after-{i}/results.json')
 assert r['passed'] and r['actualV8Gc'] and not r['actualModel'] and r['onlyFreshCallDispatched'] and len(r['cases'])==2
 assert all(c['retainedBefore'] and c['releasedAfter'] and c['rpcCount']==1 for c in r['cases'])
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
native=read(root/'readiness-regression/results.json')
assert native['passed'] and native['completed'] and native['emergencyCleanup']==0
assert native['actualProductionChatElectronScopeAndQwen'] and native['shared']['remainingOwnerRealInference'] and native['last']['workerAbsentBeforeScopedTeardown']
assert native['candidateSha256']==sha('target/release/oyvyo-agent')==old['candidateSha256']
for p,h in native['compiledSha256'].items():assert sha(p)==h,p
assert native['scriptSha256']==sha('src/scripts/smoke_chat_shared_readiness.cjs')
assert not any(op in ['model_download','model_download_start'] for op in native['operations'])
for f in ['lint.log','build-ts.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'error TS' not in (root/'typecheck.log').read_text()
assert re.search(r'Tests\s+49 passed',(root/'targeted.log').read_text())
ts=(root/'typescript.log').read_text()
assert re.search(r'Test Files\s+220 passed',ts) and re.search(r'Tests\s+4155 passed',ts)
assert 'not-attested' in (root/'audit.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in ['src/scripts/verify_queued_reasoning_retirement.cjs',str(base/'queued-reasoning-retirement-contract.md'),'docs/evidence/complete-agent-architecture/local-backend-sampling/comparison-review.md']:sources[p]=sha(p)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'4.7 partial: remove queued reasoning snapshot and caller listeners at abort before dispatch; retain bounded tombstone count until serialization drains; dispatched SDK ownership remains unchanged.',
 'contract':str(base/'queued-reasoning-retirement-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested',
 'modelDecision':old['modelDecision'],'changedPriorSources':changed,'changedPriorCompiled':compiled,
 'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4155,'files':220,'fresh':True},'targeted':{'passed':49,'newCases':1},
 'rust':{'passed':558,'ignored':9,'fresh':False,'sourceAndBinaryUnchangedFromPredecessor':True},
 'reachability':{'historicalRetentionsReproduced':2,'currentProcesses':3,'casesPerProcess':2,'actualV8Gc':True,'controlledSdk':True,'actualModel':False},
 'realQwenReadinessChatRegression':{'processes':1,'passed':True,'controlledIntentAndShell':True,'emergencyCleanup':0,'producerExitCode':0},
 'typecheck':'passed','lint':'passed for changed TS source and test','openSpecStrict':'passed','audit':'passed','matrix':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'inventoryRefreshDoesNotRenewHistoricalProof':True,'sourceAndCompiledBeforeMatchPreviousSeal':True},
 'limitations':['GC probe observes schema snapshot reachability, not RSS or collection timing in ordinary production. Messages share the same retired snapshot reference by code inspection.',
 'SDK is controlled in GC probe. Native regression uses actual Qwen0.5B and Electron/SDK/Rust with controlled intent/shell; no holdout quality or rendered main UI acceptance.',
 'Retired queue entries remain counted until barrier drains to prevent unbounded cancellation tombstones. In-flight native ownership is not released early.',
 'Full4.7 workers/buffers/resources/platform matrix and all remaining tasks remain open; Windows Job Object descendant containment still requires implementation and native proof.',
 'No models downloaded or substituted; no provider account/cloud/signing/publication/commit. Native Rust suite is historical for identical sources/binary, not rerun.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},
 'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'sealed':True,'checks':validation['checks'],'changedSources':changed},indent=2))
