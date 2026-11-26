from pathlib import Path
import json,hashlib,datetime,re,subprocess
root=Path('docs/evidence/complete-agent-architecture/native-destination-placeholders')
base=Path('openspec/changes/complete-agent-architecture')
previous=Path('docs/evidence/complete-agent-architecture/encoded-url-privacy/validation.json')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
old=read(previous)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,('historical evidence changed',p)
prior_audit=read(root/'previous-baseline-audit.json')
assert sha(root/'previous-baseline-audit.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
assert sha(root/'destination-before.rs')==old['sourceSha256']['crates/oyvyo-core/src/action_destination.rs']
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted([str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','runtime-contract-inventory.md','traceability.md']]+['crates/oyvyo-core/src/action_destination.rs']),changed
compiled_changed=[p for p,h in old['compiledSha256'].items() if sha(p)!=h]
assert compiled_changed==['target/release/oyvyo-agent'],compiled_changed
candidate=sha('target/release/oyvyo-agent');assert candidate!=old['candidateSha256']
before=read(root/'native-before/results.json')
assert before['frozenSha256']['target/release/oyvyo-agent']==old['candidateSha256']
assert before['frozenSha256'][str(root/'destination-before.rs')]==sha(root/'destination-before.rs')
assert len([r for r in before['cases'] if not r['passed'] and r['permission']=='allow'])==6
for i in range(1,4):
 a=read(root/f'native-current-{i}/results.json')
 assert a['passed'] and len(a['cases'])==9 and a['browserActions']==0
 assert a['actualSdkRustPolicy'] and a['syntheticLoopbackPlanner'] and not a['realModel']
 assert a['sidecarStopped'] and a['temporaryDataRemoved']
 for p,h in a['frozenSha256'].items():assert sha(p)==h,(p,i)
 assert sum(r['permission']=='deny' and r['state']=='Failed' and r['stepCount']==0 for r in a['cases'])==5
 assert sum(r['permission']=='ask' and r['state']=='WaitingApproval' for r in a['cases'])==1
 assert sum(r['permission']=='allow' for r in a['cases'])==2
 assert sum(r['legacySuspendedControl'] and r['state']=='Suspended' for r in a['cases'])==1
main=read(root/'main-chat-regression/results.json');assert main['passed'] and main['closedAndCleaned']
for p,h in read(root/'main-chat-regression/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
rust=(root/'rust-full.log').read_text()
counts=[tuple(map(int,x)) for x in re.findall(r'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;',rust)]
assert sum(x[0] for x in counts)==545 and sum(x[1] for x in counts)==8,counts
assert '3 failed' in (root/'rust-before.log').read_text()
assert '14 passed; 0 failed' in (root/'rust-after.log').read_text()
assert 'Finished' in (root/'build.log').read_text()
ts=re.sub(r'\x1b\[[0-9;]*m','',(root/'typescript.log').read_text())
assert re.search(r'Test Files\s+220 passed',ts),ts[-1000:]
assert re.search(r'Tests\s+4123 passed',ts),ts[-1000:]
assert not (root/'typecheck.log').read_text().strip()
assert not (root/'diff.log').read_text().strip()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
assert 'not-attested' in (root/'audit.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower()
assert read(root/'cleanup.json')['removed']
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'native-destination-placeholders-contract.md'),'src/scripts/verify_native_destination_placeholders.cjs']:sources[p]=sha(p)
evidence={str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}
seal={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),
 'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6partial: Rust destination privacy classifier original+8percent layers; redacted navigation/private-reference URI/opaque URI refused, redacted link requires ask. No URI rewrite;6old unsafe admissions,3current SDK/Rust*9synthetic cases,0browser dispatch.',
 'contract':str(base/'native-destination-placeholders-contract.md'),'previousValidation':str(previous),'previousValidationSha256':sha(previous),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],
 'progress':{'completed':30,'total':55,'remaining':25},'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested',
 'changedPriorSources':changed,'changedPriorCompiled':compiled_changed,
 'candidateSha256':candidate,'nativeBinaryUnchanged':False,'candidateBinaryChanged':True,
 'checks':{'typescript':{'passed':4123,'files':220,'fresh':True},
 'rust':{'passed':545,'ignored':8,'fresh':True,'newTests':4,'beforeFailed':3,'targetedPassed':14},
 'releaseBuild':'passed; new candidate hash frozen in all current native producers',
 'priorNativeUnsafeAdmissions':6,'nativePolicyProcesses':3,'nativePolicyCases':27,'nativePolicyBrowserActions':0,
 'perProcess':{'newFailedZeroStepDenials':5,'redactedLinkAsk':1,'publicAllowControls':2,'legacyLiteralSuspendedControl':1},
 'mainChatProcesses':1,'mainChatPhysicalCommands':['replaceText','clickId'],
 'typecheck':'passed','audit':'passed','matrix':{'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'},'openSpecStrict':'passed','diff':'passed','cleanup':'own recreated cache removed; others preserved'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'priorAuditSnapshotMatchesSeal':True,'priorPolicySnapshotMatchesSeal':True,'nativeBeforeBinaryHashMatchesPredecessor':True,'oldBinaryOverwrittenByReleaseBuild':True,'oldBinaryNotRehashedAtCurrentPath':True,'excludedFixtureAttempts':['native-before-initial','native-before-context','native-before-bounds'],'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['SDK/Rust policy cases use synthetic typed observation/planner/grant and dispatch no browser action; admitted planning step is not physical execution. Literal marker control already suspends through prior recovery, separate from new deny policy reasons.','Mainchat Chromium input is real but planner/reviewer/guidance/consent synthetic; hidden-renderer scheduling flags explicit in contract. No real model quality/default rendered UI acceptance.','Bounded percent decoding only. No universal transform/secret discovery/network interception/full2.6/privacy retention/release claim. Host navigate guard symmetry and observed-value retention remain to audit.','Only Qwen0.5B; alternative comparison declined; no weights/account/cloud/signing/publication/staging/commit.30of55 and18/32/13 unchanged.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':evidence}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'sealed':True,'checks':seal['checks'],'changedPriorSources':changed,'candidateSha256':candidate},indent=2))
