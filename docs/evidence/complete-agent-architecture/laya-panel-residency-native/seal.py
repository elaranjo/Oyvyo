from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/laya-panel-residency-native');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/export-readback-nonblocking/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']),changed
assert all(sha(p)==h for p,h in old['compiledSha256'].items())
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
assert sha(root/'previous-baseline-audit.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
assert all(sha(p)==h for p,h in old['sourceSha256'].items() if p.startswith('crates/') or p.endswith('.ts'))
script='src/scripts/verify_laya_panel_residency.cjs';pids=[];installed=None
for i in range(1,4):
 a=read(root/f'native-{i}/results.json');assert a['passed'] and a['completed'] and a['sidecarStopped'] and a['closedNativeWindows'] and a['temporaryDataRemoved']
 assert a['actualLayaOnnx'] and a['actualElectronPreloadIpcRegistryModelManagerAndQwen'] and a['syntheticShellAndExtensionWiring'] and not a['actualFullMainOrRenderedProductUi']
 assert a['scriptSha256']==sha(script) and a['candidateSha256']==sha('target/release/oyvyo-agent')
 for p,h in a['compiledSha256'].items():assert sha(p)==h,p
 assert len(a['layaResidencyChecks'])==4 and len(set(c['nativePid'] for c in a['layaResidencyChecks']))==1
 pids.append(a['layaResidencyChecks'][0]['nativePid'])
 assert all(c['state']=='ready' and c['actualOnnxDecision'] and c['knownGoldenNotHoldout'] for c in a['layaResidencyChecks'])
 assert a['installedBefore']==a['installedAfter']
 if installed is None:installed=a['installedBefore']
 assert a['installedBefore']==installed
 assert a['outboundProxyRequests']==0 and a['modelDownloadRequests']==0 and 'model_download' not in a['operations']
 assert a['normalClosePreservedPrivatePanelAndActualQwenWithoutReload'] and a['rendererCrashPreservedOtherPanel'] and a['lastPhysicalOwnerDestroyed'] and a['registryInvalidation']['immediateLastOwnerReleaseWithoutRendererMessage']
 assert a['llamaRuntimeSha256']==sha('build-resources/llama-runtime/llama-server')
 assert a['onnxRuntimeManifestSha256']==sha('build-resources/onnxruntime/oyvyo-runtime-manifest.json')
 assert installed['onnxruntimeSha256']==sha('build-resources/onnxruntime/libonnxruntime.1.30.0.dylib')
assert len(set(pids))==3,pids
assert read(root/'native-initial-missing-gate/results.json')['scriptSha256']==sha(root/'harness-before-required-gate.cjs')
assert '80 passed' in (root/'targeted.log').read_text()
for f in ['script-syntax.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();matrix=read(root/'matrix.log');assert matrix=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower();assert all(c['removed'] and c['liveReferences']==0 for c in read(root/'cleanup.json')['onlyOwnRecreatedCaches'])
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'laya-panel-residency-native-contract.md'),script,'build-resources/onnxruntime/oyvyo-runtime-manifest.json']:sources[p]=sha(p)
seal={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'4.7partial: actual installed pinned Laya ONNX residency through3 independent real Electron/preload/IPC/registry/SDK/Rust and Qwen0.5B processes,4native Laya checks each. Close/crash/lastowner/registry/forced Embedded and Laya API unload do not remove Laya availability. Public known golden only; product unchanged.',
 'contract':str(base/'laya-panel-residency-native-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],'progress':old['progress'],'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested','changedPriorSources':changed,'changedPriorCompiled':[],'candidateSha256':old['candidateSha256'],'nativeBinaryUnchanged':True,
 'installedLayaAndRuntime':installed,
 'checks':{'nativeRealLayaElectronProcesses':3,'nativeLayaTransitionChecks':12,'actualQwenReplies':3,'outboundProxyRequests':0,'modelDownloadRequests':0,'modelArtifactsUnchangedBeforeAfter':True,'distinctNativeSidecarPids':pids,
 'targeted':{'passed':80,'files':5,'fresh':True},'typescript':{'passed':4147,'files':220,'fresh':False,'productTypeScriptAndCompiledUnchangedFromPreviousSeal':True},
 'rust':{'passed':545,'ignored':8,'fresh':False,'sourceAndBinaryUnchangedFromPreviousSeal':True},
 'typecheck':'inherited; all TypeScript source and compiled unchanged','lint':'inherited; no TypeScript edits','scriptSyntax':'passed','audit':'passed','matrix':matrix,'openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'priorAuditSnapshotMatchesSeal':True,'initialRunMissingRequiredHostGateExcludedFromFinalThree':True,'initialProducerSnapshotHashMatchesItsReport':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'remainingConcrete47Gaps':['LayaService.decide response.recv has no deadline/cancellation recovery; command channel lacks explicit capacity. No stalled-ONNX cancellation proof here.','Full transient buffers/queues/workers/forced disconnect/session/resource matrix remains. Unix worker group proof does not establish Windows descendant cleanup.'],
 'limitations':['Known public golden, not holdout/calibration/real quality or evidence to authorize actions/confirm pixels. Diagnostic latency is not resource/performance baseline.','Synthetic shell/extension wiring with real native components; no full main/rendered product UI/installed or cross-platform proof. Same sidecar and continued native decisions prove availability across tested transitions, not direct introspection of ONNX session pointer.','No product code changed.4147TS/545Rust8ignored inherited with unchanged sources/compiled/binary;80targeted/audit fresh.30/55 and18/32/13 unchanged;onlyQwen0.5B;no new weights/cloud/account/staging/commit/signing/publication.'],
 'sourceSha256':sources,'compiledSha256':old['compiledSha256'],'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':seal['checks'],'changedSources':changed},indent=2))
