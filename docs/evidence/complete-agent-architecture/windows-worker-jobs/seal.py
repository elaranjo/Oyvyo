from pathlib import Path
import json,hashlib,re,datetime,tomllib
root=Path('docs/evidence/complete-agent-architecture/windows-worker-jobs');base=Path('openspec/changes/complete-agent-architecture')
prior=Path('docs/evidence/complete-agent-architecture/queued-reasoning-retirement/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['Cargo.lock','crates/oyvyo-agent-sidecar/Cargo.toml','crates/oyvyo-agent-sidecar/src/model_runtime.rs','crates/oyvyo-agent-sidecar/src/worker_process.rs']+[str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled==['target/release/oyvyo-agent'],compiled
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('worker-before.rs','crates/oyvyo-agent-sidecar/src/worker_process.rs'),('model-runtime-before.rs','crates/oyvyo-agent-sidecar/src/model_runtime.rs'),('sidecar-before.toml','crates/oyvyo-agent-sidecar/Cargo.toml'),('Cargo-before.lock','Cargo.lock'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source],snapshot
before=tomllib.loads((root/'Cargo-before.lock').read_text());owner=next(p for p in before['package'] if p['name']=='oyvyo-agent-sidecar');owner['dependencies'].append('windows-sys 0.61.2');assert before==tomllib.loads(Path('Cargo.lock').read_text())
cleanup=read(root/'toolchain-cleanup.json');assert cleanup['removed'] and cleanup['producersConfirmedTerminalBeforeCleanup'] and not Path(cleanup['root']).exists()
assert cleanup['compilerAndStdArchivesMatchedOfficialChecksums'] and cleanup['globalToolchainUnchanged']
tool=read(root/'cross-toolchain.json');assert tool['actualSha256']==tool['officialChecksum']
for part in ['compiler','msvcStd']:assert tool[part]['actualSha256']==tool[part]['officialChecksum']
assert '(Homebrew)' not in (root/'official-compiler-version.txt').read_text()
for target in ['x86_64-pc-windows-gnu','x86_64-pc-windows-msvc']:
 r=read(root/target/'results.json');assert r['passed'] and r['frozenInputsUnchanged'] and r['exitCode']==0
 assert r['crossTypecheckOnly'] and not r['nativeWindowsExecution'] and not r['fullWorkspaceCompiled'] and r['actualProductModulesIncludedByPath']
 frozen=read(root/target/'frozen-before-run.json')
 for p,h in frozen.items():
  assert cleanup['allFrozenInputsVerifiedBeforeRemoval'][p]==h
  if not p.startswith(cleanup['root']+'/'):assert sha(p)==h,p
assert 'incompatible version of rustc' in (root/'cross-check-homebrew-incompatible.log').read_text()
initial=read(root/'initial-pin-check.json');assert not initial['nativeProducerStarted'] and not initial['productChanged'] and not initial['modelDownloaded']
native=read(root/'native-regressions.json');assert native['passed'] and native['frozenInputsUnchanged'] and native['actualQwen05B'] and not native['nativeWindowsExecution']
assert len(native['rounds'])==3 and all(r['passed'] and r['producerExitCode']==0 and r['removedAfterProducerExit'] and not Path(r['ownTemporaryRoot']).exists() for r in native['rounds'])
frozen=read(root/'native-frozen-before-run.json')
for p,h in frozen.items():assert sha(p)==h,p
for i in range(1,4):
 assert '11 passed; 0 failed; 0 ignored' in (root/f'worker-groups-{i}.log').read_text()
 r=read(root/f'readiness-{i}/results.json');assert r['passed'] and r['completed'] and r['emergencyCleanup']==0
 assert r['candidateSha256']==sha('target/release/oyvyo-agent') and r['scriptSha256']==sha('src/scripts/smoke_chat_shared_readiness.cjs')
 assert r['shared']['remainingOwnerRealInference'] and r['last']['workerAbsentBeforeScopedTeardown']
 assert r['actualProductionChatElectronScopeAndQwen'] and r['intentAndShellRegistrationFixture']
 assert not any(op in ['model_download','model_download_start'] for op in r['operations'])
 for p,h in r['compiledSha256'].items():assert sha(p)==h,p
rust=(root/'rust-full.log').read_text();counts=[tuple(map(int,x)) for x in re.findall(r'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;',rust)]
assert sum(x[0] for x in counts)==563 and sum(x[1] for x in counts)==9,counts
assert 'Finished' in (root/'build-rust.log').read_text() and 'Finished' in (root/'check-host.log').read_text()
for f in ['rust-format.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'};assert 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in ['crates/oyvyo-agent-sidecar/src/windows_worker.rs','crates/oyvyo-agent-sidecar/src/windows_worker_encoding.rs',str(base/'windows-worker-jobs-contract.md')]:sources[p]=sha(p)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'4.7 partial: Windows atomic Job Object assignment before execution, noninherited kill-on-close job, stdio handle allowlist, bounded UTF16 args/environment and whole-job stop/poll. Unix group ownership preserved through fixed WorkerCommand.',
 'contract':str(base/'windows-worker-jobs-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':compiled,'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':False,
 'checks':{'rust':{'passed':563,'ignored':9,'fresh':True,'newPortableCases':5,'nativeWindowsTestsPreparedNotExecuted':5,'nativeWindowsSubprocessFixtureDefaultIgnored':True},
 'windowsCrossTypecheck':{'gnu':True,'msvc':True,'realSourceModules':True,'fullWindowsWorkspace':False,'nativeWindowsExecution':False,'compiler':'official1.93.1 in temporary directory','componentChecksumsVerified':True,'globalToolchainUnchanged':True},
 'nativeUnixWorkerProcesses':{'rounds':3,'casesPerRound':11,'includesPortableEncoding':True},'realQwenChatReadinessProcesses':{'rounds':3,'controlledIntentAndShell':True,'emergencyCleanup':0},
 'typescript':{'passed':4155,'files':220,'fresh':False,'sameTsSourceAndJsCompiledAsPredecessor':True,'doesNotRenewOldNativeCandidateProof':True},
 'hostCargoCheck':'passed','releaseBuild':'passed','changedRustFormatting':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'beforeSnapshotsMatchPredecessor':True,'lockfileOnlyOneNewDirectDependencyEdgeNoVersionUpdates':True,'initialHomebrewCompilerMismatchExcludedFromFinalPass':True,'initialProbePinTypoRefusedBeforeAnyNativeLaunch':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Windows Job tests are compiled with actual Win32 bindings but NOT executed on this macOS host. Cross-typecheck is not linking/full Windows workspace/native package proof. Existing native-rust CI configuration is not execution; Windows Server runner does not establish product Windows11 acceptance.',
 'Five native Windows tests plus ignored subprocess fixture are prepared. macOS Unix tests/native Qwen startup/cancellation pass for the new candidate; this is not Windows runtime or full4.7 acceptance.',
 'Qwen golden JSON and controlled chat intent/shell do not establish holdout quality, rendered main UI, ShowUI image inference, Laya residence on this rebuilt binary, prolonged resource/RSS bounds or signed installed packages.',
 'Job containment covers associated child processes without breakaway; no sandbox against out-of-job services/privileged external process creation. Failed stop does not confirm worker retirement.',
 '30/55,18/32/13,124scenarios/63criteria preserved; no model substitution/download, account/cloud/signing/publication/commit. Official temporary compiler/std components removed only after producer completion and frozen hash verification.'],
 'nativeFrozenInputs':frozen,'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':validation['checks'],'candidate':validation['candidateSha256']},indent=2))
