from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/laya-ort-termination');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/laya-bounded-decision/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/laya_request.rs','crates/oyvyo-agent-sidecar/src/laya_runtime.rs','src/scripts/verify_laya_bounded_cancellation.cjs']+[str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled_changed=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled_changed==['target/release/oyvyo-agent'],compiled_changed
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('main-before.rs','crates/oyvyo-agent-sidecar/src/main.rs'),('request-before.rs','crates/oyvyo-agent-sidecar/src/laya_request.rs'),('runtime-before.rs','crates/oyvyo-agent-sidecar/src/laya_runtime.rs'),('bounded-verifier-before.cjs','src/scripts/verify_laya_bounded_cancellation.cjs'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source],snapshot
assert sha('Cargo.lock')==old['sourceSha256']['Cargo.lock'];candidate=sha('target/release/oyvyo-agent');assert candidate!=old['candidateSha256']
api=read(root/'ort-api-source.json');assert sha(api['sourcePath'])==api['sourceSha256']
installed=None;test_binary=None
for i in range(1,4):
 a=read(root/f'native-ort-{i}/results.json');assert a['passed'] and a['actualPinnedLayaAndOnnx'] and a['nativeTerminationErrorAndSameSessionReuse'] and a['explicitNativeTestPassed'] and a['frozenInputsUnchanged']
 assert a['exit']=={'code':0,'signal':None} and not a.get('terminationRequested',False)
 assert a['optimizedNativeRustTest'] and a['testOnlyRunEntryWitness'] and not a['productionKernelStepIntrospection'] and a['RUST_MIN_STACK']==16777216
 for p,h in a['frozenSha256'].items():assert sha(p)==h,p
 current={p:h for p,h in a['frozenSha256'].items() if p.startswith('target/release/deps/')};assert len(current)==1
 if test_binary is None:test_binary=current
 assert current==test_binary
 a=read(root/f'native-cancel-{i}/results.json');assert a['passed'] and a['cooperativeTerminationCapability'] and a['normalShutdown'] and a['shutdownPendingRejected'] and a['sidecarStopped'] and a['temporaryDataRemoved']
 assert not a['directOrtTerminationErrorObservedByThisSdkProbe'];assert len(a['checks'])==5
 for p,h in a['frozenSha256'].items():assert sha(p)==h,p
 assert a['outboundProxyRequests']==0 and a['modelDownloadRequests']==0 and a['installedBefore']==a['installedAfter']
 if installed is None:installed=a['installedBefore']
 assert a['installedBefore']==installed
 a=read(root/f'native-residency-{i}/results.json');assert a['passed'] and a['sidecarStopped'] and a['closedNativeWindows'] and a['temporaryDataRemoved'] and a['actualLayaOnnx']
 assert len(a['layaResidencyChecks'])==4 and a['candidateSha256']==candidate and a['scriptSha256']==sha('src/scripts/verify_laya_panel_residency.cjs')
 for p,h in a['compiledSha256'].items():assert sha(p)==h,p
 assert a['installedBefore']==a['installedAfter']==installed
 assert a['outboundProxyRequests']==0 and not any(op in ['model_download_start','model_download'] for op in a['operations'])
legacy=read(root/'legacy-entrypoint/results.json');assert legacy['passed'] and legacy['cooperativeTerminationCapability'] and legacy['sidecarStopped'] and legacy['temporaryDataRemoved']
for p,h in legacy['frozenSha256'].items():assert sha(p)==h,p
main=read(root/'main-chat-regression/results.json');assert main['passed'] and main['closedAndCleaned']
for p,h in read(root/'main-chat-regression/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
assert '1 passed; 0 failed; 0 ignored' in (root/'native-ort-initial-unoptimized.log').read_text()
assert 'no longer appears to be running' in (root/'native-initial-sample.log').read_text()
rust=(root/'rust-full.log').read_text();counts=[tuple(map(int,x)) for x in re.findall(r'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;',rust)]
assert sum(x[0] for x in counts)==558 and sum(x[1] for x in counts)==9,counts
assert '18 passed; 0 failed; 2 ignored' in (root/'rust-targeted.log').read_text()
ts=re.sub(r'\x1b\[[0-9;]*m','',(root/'typescript.log').read_text());assert re.search(r'Test Files\s+220 passed',ts) and re.search(r'Tests\s+4154 passed',ts),ts[-1000:]
for f in ['typecheck.log','script-syntax.log','diff.log']:assert not (root/f).read_text().strip(),f
for f in ['build-rust.log','build-native-test.log']:assert 'Finished' in (root/f).read_text(),f
assert 'not-attested' in (root/'audit.log').read_text();matrix=read(root/'matrix.log');assert matrix=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower();assert all(c['removed'] and c['liveReferences']==0 for c in read(root/'cleanup.json')['onlyOwnRecreatedCaches'])
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'laya-ort-termination-contract.md'),'src/scripts/verify_laya_cooperative_termination.cjs','src/scripts/verify_laya_native_ort_termination.cjs']:sources[p]=sha(p)
seal={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'4.7partial: request-owned RunOptions cooperative termination outside control mutex; registration cleanup and worker lease retained until actual return. Same ONNX session reused with fresh options, no unterminate. Native feature capability advertised.',
 'contract':str(base/'laya-ort-termination-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],'progress':old['progress'],'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested','changedPriorSources':changed,'changedPriorCompiled':compiled_changed,
 'candidateSha256':candidate,'nativeBinaryUnchanged':False,'candidateBinaryChanged':True,'optimizedNativeTestBinary':test_binary,'installedLayaAndRuntime':installed,
 'checks':{'typescript':{'passed':4154,'files':220,'fresh':True},'rustDefault':{'passed':558,'ignored':9,'fresh':True,'newUnitCases':4},'rustTargeted':{'passed':18,'ignored':2},
 'explicitNativeOrtTest':{'processes':3,'passed':3,'nativeTerminationErrorObserved':True,'sameSessionReuse':True,'defaultIgnoredButExplicitlyExercisedHere':True,'otherDefaultIgnoredTestsNotClaimed':8},
 'nativeSdkTerminationProcesses':3,'nativeRealResidencyProcesses':3,'nativeLayaResidencyTransitions':12,'legacyVerifierEntrypointProcesses':1,'mainChatProcesses':1,
 'modelDownloadRequests':0,'outboundProxyRequests':0,'modelArtifactsUnchangedBeforeAfter':True,'build':'optimized sidecar and native test binary passed','typecheck':'passed','lint':'inherited TypeScript check; all TypeScript source and compiled unchanged; new scripts executed and syntax checked','audit':'passed','matrix':matrix,'openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'priorSourceAndProducerSnapshotsMatchSeal':True,'initialUnoptimizedNativePassNotCountedAmongThreeFrozenFinalRuns':True,'sampleAfterProcessEndedExcludedFromPerformanceOrFailureProof':True,'nativeTestWitnessIsCfgTestOnlyAndProductionOrtCallIsSharedSource':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Cooperative request is not immediate worker termination. Lease remains until actual return, including failure to request terminate; no hard deadline/kill guarantee for every kernel/provider or I/O. Native test proves ORT termination error and same-session reuse on the exercised graph/runtime/host.','Native ORT test uses optimized cfg(test) binary, test-only entry witness and16MiB test stack; no production kernel-step introspection. SDK probe does not infer native error from timing, relying on the separate direct native test.','Known public golden data/synthetic shell; no holdout/quality/pixel authority/RSS baseline/full rendered UI/package/platform proof. Full4.7resources/buffers/workers/session matrix remains.','30/55 and18/32/13 unchanged;onlyQwen0.5B;no alternate weights/cloud/account/staging/commit/signing/publication. Default ignored tests are reported separately from the one explicitly exercised native test.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':seal['checks'],'changedSources':changed,'candidateSha256':candidate},indent=2))
