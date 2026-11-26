from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/laya-bounded-decision');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/laya-panel-residency-native/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/model_download.rs','src/core/rust_sidecar_client.ts','src/ai/rust_laya_client.ts','src/tests/rust_sidecar_client.test.ts']+[str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled_changed=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled_changed==['dist/core/rust_sidecar_client.js','target/release/oyvyo-agent'],compiled_changed
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('main-before.rs','crates/oyvyo-agent-sidecar/src/main.rs'),('sdk-before.ts','src/core/rust_sidecar_client.ts'),('laya-client-before.ts','src/ai/rust_laya_client.ts'),('model-download-before-fixture-uniqueness.rs','crates/oyvyo-agent-sidecar/src/model_download.rs'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source],snapshot
# Downloader changes are confined to its cfg(test) module.
assert (root/'model-download-before-fixture-uniqueness.rs').read_text().split('#[cfg(test)]')[0]==Path('crates/oyvyo-agent-sidecar/src/model_download.rs').read_text().split('#[cfg(test)]')[0]
assert sha('Cargo.lock')==old['sourceSha256']['Cargo.lock']
candidate=sha('target/release/oyvyo-agent');assert candidate!=old['candidateSha256']
prior_consumer=read('docs/evidence/complete-agent-architecture/laya-panel-residency-native/native-1/results.json')
assert sha('dist/ai/rust_laya_client.js')!=prior_consumer['compiledSha256']['dist/ai/rust_laya_client.js']
installed=None
for i in range(1,4):
 a=read(root/f'native-cancel-{i}/results.json');assert a['passed'] and a['normalShutdown'] and a['shutdownPendingRejected'] and a['sidecarStopped'] and a['temporaryDataRemoved']
 assert a['actualInstalledLayaOnnx'] and a['actualSdkRust'] and not a['realStalledOnnxInjected'] and not a['onnxKernelInterruptionClaim']
 assert a['busyRefusals']>=1 and len(a['checks'])==6 and a['outboundProxyRequests']==0 and a['modelDownloadRequests']==0
 assert not any(r['type'] in ['model_download_start','model_download'] for r in a['requests'])
 assert any(r['type']=='cancel' for r in a['requests']) and any(r['type']=='shutdown' for r in a['requests'])
 for p,h in a['frozenSha256'].items():assert sha(p)==h,(p,i)
 assert a['installedBefore']==a['installedAfter']
 if installed is None:installed=a['installedBefore']
 assert a['installedBefore']==installed
 a=read(root/f'native-residency-{i}/results.json');assert a['passed'] and a['sidecarStopped'] and a['closedNativeWindows'] and a['temporaryDataRemoved']
 assert a['actualLayaOnnx'] and a['normalClosePreservedPrivatePanelAndActualQwenWithoutReload']
 assert len(a['layaResidencyChecks'])==4 and len(set(c['nativePid'] for c in a['layaResidencyChecks']))==1
 assert a['candidateSha256']==candidate and a['scriptSha256']==sha('src/scripts/verify_laya_panel_residency.cjs')
 for p,h in a['compiledSha256'].items():assert sha(p)==h,p
 assert a['installedBefore']==a['installedAfter']==installed
 assert a['outboundProxyRequests']==0 and not any(op in ['model_download_start','model_download'] for op in a['operations'])
 assert a['llamaRuntimeSha256']==sha('build-resources/llama-runtime/llama-server')
 assert a['onnxRuntimeManifestSha256']==sha('build-resources/onnxruntime/oyvyo-runtime-manifest.json')
# Recheck the historical producer's full operation list, whose counter used the legacy alias.
for i in range(1,4):assert not any(op in ['model_download_start','model_download'] for op in read(f'docs/evidence/complete-agent-architecture/laya-panel-residency-native/native-{i}/results.json')['operations'])
assert installed['onnxruntimeSha256']==sha('build-resources/onnxruntime/libonnxruntime.1.30.0.dylib')
intermediate=read(root/'native-cancel-before-disconnect-priority/results.json')
assert intermediate['frozenSha256']['target/release/oyvyo-agent']!=candidate
assert intermediate['frozenSha256']['src/scripts/verify_laya_bounded_cancellation.cjs']==sha(root/'harness-before-lowercase-proxy.cjs')
assert intermediate['frozenSha256']['crates/oyvyo-agent-sidecar/src/laya_request.rs']==sha(root/'laya-request-before-disconnect-priority.rs')
main=read(root/'main-chat-regression/results.json');assert main['passed'] and main['closedAndCleaned'] and main['actualRustAuthority']
for p,h in read(root/'main-chat-regression/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
rust=(root/'rust-full.log').read_text();counts=[tuple(map(int,x)) for x in re.findall(r'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;',rust)]
assert sum(x[0] for x in counts)==554 and sum(x[1] for x in counts)==8,counts
assert '14 passed; 0 failed; 1 ignored' in (root/'rust-targeted.log').read_text()
assert '989 passed' in (root/'sdk-tests.log').read_text();assert '1 failed | 982 skipped' in (root/'sdk-deadline-before.log').read_text()
ts=re.sub(r'\x1b\[[0-9;]*m','',(root/'typescript.log').read_text());assert re.search(r'Test Files\s+220 passed',ts) and re.search(r'Tests\s+4154 passed',ts),ts[-1000:]
for f in ['build-ts.log','typecheck.log','lint.log','script-syntax.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'Finished' in (root/'build-rust.log').read_text();assert 'not-attested' in (root/'audit.log').read_text()
matrix=read(root/'matrix.log');assert matrix=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower();assert all(c['removed'] and c['liveReferences']==0 for c in read(root/'cleanup.json')['onlyOwnRecreatedCaches'])
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'laya-bounded-decision-contract.md'),'crates/oyvyo-agent-sidecar/src/laya_request.rs','src/scripts/verify_laya_bounded_cancellation.cjs','src/tests/rust_laya_client.test.ts']:sources[p]=sha(p)
compiled={p:sha(p) for p in old['compiledSha256']};compiled['dist/ai/rust_laya_client.js']=sha('dist/ai/rust_laya_client.js')
seal={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'4.7partial: bounded30s/poll20ms Laya caller wait, worker-owned single-flight lease and channel1, exact request cancellation capability and interrupted reply-family guard. Underlying ONNX slot retained until actual retirement; no kernel interruption claim.',
 'contract':str(base/'laya-bounded-decision-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],'progress':old['progress'],'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested','changedPriorSources':changed,'changedPriorCompiled':compiled_changed,'changedPriorConsumerCompiled':['dist/ai/rust_laya_client.js'],'priorConsumerCompiledWitness':'docs/evidence/complete-agent-architecture/laya-panel-residency-native/native-1/results.json',
 'candidateSha256':candidate,'nativeBinaryUnchanged':False,'candidateBinaryChanged':True,'installedLayaAndRuntime':installed,
 'checks':{'typescript':{'passed':4154,'files':220,'fresh':True,'newCases':7},'sdkTargeted':{'passed':989,'files':2,'fresh':True},
 'rust':{'passed':554,'ignored':8,'fresh':True,'newCases':9},'rustTargeted':{'passed':14,'ignored':1,'fresh':True},
 'nativeRealCancellationProcesses':3,'nativeCancellationChecks':18,'nativeBusyWorkerObservedAfterCallerRetirement':3,'nativeReuseAfterActualRetirement':3,'nativeNormalShutdownDuringPendingCall':3,
 'nativeResidencyProcesses':3,'nativeRealLayaResidencyTransitions':12,'actualQwenReplies':3,'mainChatProcesses':1,'mainChatPhysicalCommands':['replaceText','clickId'],
 'modelDownloadRequests':0,'outboundProxyRequests':0,'modelArtifactsUnchangedBeforeAfter':True,'build':'tsc and release Rust passed','typecheck':'passed','lint':'4changed TypeScript files passed','scriptSyntax':'passed','audit':'passed','matrix':matrix,'openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'priorSourceSnapshotsMatchSeal':True,'additionalChangedCompiledComparedToPriorNativeConsumer':True,'priorDownloadCounterLegacyAliasCheckedAgainstFullOperationLists':True,'intermediateNativeCandidateExcludedAndProducerSnapshotsMatch':True,'sdkFamilyDeadlineAndRustTempFixtureFailuresPreserved':True,'fullTsFirstFailedStaleTestOwnerInventoryThenRerunAfterRefresh':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Cancellation/deadline retire caller interest, not an ONNX kernel. A retained/stalled kernel owns one slot until return or process exit; controlled worker unit tests cover held/deadline behavior, real native cases use actual busy normal inference and do not inject a permanently stalled ONNX kernel.','Native Laya/Qwen use public known golden data, no holdout/quality/pixel authority/resource baseline. Residency uses synthetic shell/wiring with real Electron components, no full rendered product/package/other-platform proof.','Mainchat planner/reviewer/guidance/consent controlled, hidden-renderer flags documented.4.7still partial for full buffers/workers/lifecycle/resources/platform matrix.','30/55 and18/32/13 unchanged;onlyQwen0.5B;no alternate weights/cloud/account/staging/commit/signing/publication. Ignored Rust tests remain ignored.'],
 'sourceSha256':sources,'compiledSha256':compiled,'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':seal['checks'],'changedSources':changed,'candidateSha256':candidate},indent=2))
