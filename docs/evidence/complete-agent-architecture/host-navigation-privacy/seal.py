from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/host-navigation-privacy');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/observed-field-retention/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['src/security/agent_private_input.ts','src/core/browser_task_runtime.ts','src/tests/agent_private_input.test.ts','src/tests/browser_task_runtime.test.ts']+[str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled_changed=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h)
assert compiled_changed==['dist/core/browser_task_runtime.js','dist/security/agent_private_input.js'],compiled_changed
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source,group in [('private-input-before.ts','src/security/agent_private_input.ts','sourceSha256'),('runtime-before.ts','src/core/browser_task_runtime.ts','sourceSha256'),('private-input-before.cjs','dist/security/agent_private_input.js','compiledSha256'),('previous-baseline-audit.json',str(base/'baseline-audit.json'),'sourceSha256')]:assert sha(root/snapshot)==old[group][source],snapshot
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
assert all(sha(p)==h for p,h in old['sourceSha256'].items() if p.startswith('crates/'))
before=read(root/'native-before/results.json');assert len([c for c in before['cases'] if not c['passed'] and c['admitted'] and c['receiverRequests']==1])==3
assert before['isolatedPriorClassOverride'] and before['frozenSha256'][str(root/'private-input-before.cjs')]==sha(root/'private-input-before.cjs')
for i in range(1,4):
 a=read(root/f'native-current-{i}/results.json');assert a['passed'] and len(a['cases'])==4 and a['closedNativeSurfaces'] and a['temporaryDataRemoved']
 assert a['actualActionAgentCdpNavigation'] and not a['taskLoop'] and not a['rust'] and a['syntheticApprovedScope']
 for p,h in a['frozenSha256'].items():assert sha(p)==h,p
 assert all(c['noExecutionReferences'] and c['commandDestinationUnchanged'] for c in a['cases'])
 assert len([c for c in a['cases'] if c['mode']!='public' and not c['admitted'] and c['refusal'] and c['receiverRequests']==0])==3
 assert len([c for c in a['cases'] if c['mode']=='public' and c['admitted'] and c['receiverRequests']==1])==1
main=read(root/'main-chat-regression/results.json');assert main['passed'] and main['closedAndCleaned']
for p,h in read(root/'main-chat-regression/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
assert '12 failed | 415 passed (427)' in (root/'before.log').read_text()
assert '13 passed | 414 skipped (427)' in (root/'after.log').read_text()
ts=re.sub(r'\x1b\[[0-9;]*m','',(root/'typescript.log').read_text());assert re.search(r'Test Files\s+220 passed',ts) and re.search(r'Tests\s+4146 passed',ts),ts[-1000:]
for f in ['build.log','typecheck.log','lint.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();matrix=read(root/'matrix.log');assert matrix=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower();assert all(c['removed'] and c['liveReferences']==0 for c in read(root/'cleanup.json')['onlyOwnRecreatedCaches'])
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'host-navigation-privacy-contract.md'),'src/scripts/verify_host_navigation_privacy.cjs']:sources[p]=sha(p)
seal={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'2.6partial: host private destination purpose gate shared navigate/tab_create before consent and resolveCommand immediately before dispatch. No URI rewrite; encoded placeholders/known values/opaque layers refused. Local capacity failure blocks structural observation.',
 'contract':str(base/'host-navigation-privacy-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],'progress':old['progress'],'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested','changedPriorSources':changed,'changedPriorCompiled':compiled_changed,
 'candidateSha256':old['candidateSha256'],'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4146,'files':220,'fresh':True},'targeted':{'passed':13,'files':2,'skipped':414,'newCases':13,'beforeFailed':12},'negativeNativeHostReceiverAdmissions':3,'nativeProcesses':3,'nativeCases':12,'nativeRefusedZeroReceiverCases':9,'nativePublicOneReceiverControls':3,'mainChatProcesses':1,'mainChatPhysicalCommands':['replaceText','clickId'],'rust':{'passed':545,'ignored':8,'fresh':False,'sourceAndBinaryUnchangedFromPreviousSeal':True},'typecheck':'passed','lint':'4changed TypeScript files passed','build':'tsc passed','audit':'passed','matrix':matrix,'openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'snapshotSourceCompiledAuditMatchPriorSeal':True,'excludedNativeAttempts':['native-before-mode-fixture-failure','native-before-unreserved-encoding'],'excludedUnitFixtureLogs':['after-before-task-id-fixture-fix.log','after-before-approval-spy-fixture-fix.log'],'typingCorrection':'vi.mocked used for typed sidecar spies; typecheck final passed, full suite rerun afterwards','inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Native host component test isolates class/ActionAgent/CDP/HTTP, with synthetic approved scope and no Rust/planner/task loop. Prior class override is not predecessor application replay; existing Rust already denied redacted navigation. Real task-loop orchestration checked by Vitest separately.','Mainchat uses controlled planner/reviewer/guidance/consent, hidden-renderer scheduling flags; no real model quality/default UI proof.','Known protected values/credential patterns/bounded percent-layer inspection only. No universal secret/transform/network handler coverage or full2.6/file/share/privacy acceptance.','Rust545/8ignored inherited under verified unchanged source/binary.30/55 and18/32/13 unchanged;onlyQwen0.5B;no alternate download/cloud/account/staging/commit/signing/publication.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':seal['checks'],'changedSources':changed},indent=2))
