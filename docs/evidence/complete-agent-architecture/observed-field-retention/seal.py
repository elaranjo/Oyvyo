from pathlib import Path
import hashlib,json,datetime,re
root=Path('docs/evidence/complete-agent-architecture/observed-field-retention');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/native-destination-placeholders/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['src/security/agent_private_input.ts','src/tests/agent_private_input.test.ts']+[str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled_changed=[p for p,h in old['compiledSha256'].items() if sha(p)!=h];assert compiled_changed==['dist/security/agent_private_input.js'],compiled_changed
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
assert sha(root/'private-input-before.ts')==old['sourceSha256']['src/security/agent_private_input.ts']
assert sha(root/'private-input-before.cjs')==old['compiledSha256']['dist/security/agent_private_input.js']
assert sha(root/'previous-baseline-audit.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
assert all(sha(p)==h for p,h in old['sourceSha256'].items() if p.startswith('crates/'))
before=read(root/'native-before/results.json');assert len([c for c in before['cases'] if not c['passed'] and c['laterEchoPrivate'] and c['nextTaskEchoPrivate'] and c['urlCopyAllowed'] and c['pageExportAllowed']])==3
assert before['isolatedPriorClassOverride'] and before['frozenSha256'][str(root/'private-input-before.cjs')]==sha(root/'private-input-before.cjs')
for i in range(1,4):
 a=read(root/f'native-current-{i}/results.json');assert a['passed'] and len(a['cases'])==4 and a['closedNativeSurfaces'] and a['temporaryDataRemoved']
 assert a['actualChromiumObservation'] and a['syntheticModelSink'] and not a['actualProviderOrOsClipboard']
 for p,h in a['frozenSha256'].items():assert sha(p)==h,p
 assert all(c['noExecutionReferences'] for c in a['cases'])
 assert len([c for c in a['cases'] if c['name']!='search' and not c['laterEchoPrivate'] and not c['nextTaskEchoPrivate'] and not c['encodedUrlPrivate'] and not c['urlCopyAllowed'] and not c['pageExportAllowed']])==3
main=read(root/'main-chat-regression/results.json');assert main['passed'] and main['closedAndCleaned']
for p,h in read(root/'main-chat-regression/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
assert '9 failed | 57 passed (66)' in (root/'before.log').read_text()
assert '190 passed' in (root/'after.log').read_text()
ts=re.sub(r'\x1b\[[0-9;]*m','',(root/'typescript.log').read_text());assert re.search(r'Test Files\s+220 passed',ts) and re.search(r'Tests\s+4133 passed',ts),ts[-1000:]
for f in ['build.log','typecheck.log','lint.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text()
matrix=read(root/'matrix.log');assert matrix=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower()
assert all(c['removed'] and c['liveReferences']==0 for c in read(root/'cleanup.json')['onlyOwnRecreatedCaches'])
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'observed-field-retention-contract.md'),'src/scripts/verify_observed_field_retention.cjs']:sources[p]=sha(p)
seal={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'2.6partial: retain observed sensitive field/mark values for bounded redaction-only lifetime; disappearance and next task do not expose echoes.128values/4096UTF8bytes, normalization, fail-closed overflow; no executable references.',
 'contract':str(base/'observed-field-retention-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],'progress':old['progress'],'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested','changedPriorSources':changed,'changedPriorCompiled':compiled_changed,
 'candidateSha256':old['candidateSha256'],'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4133,'files':220,'fresh':True},'targeted':{'passed':190,'files':4,'newCases':10,'beforeFailed':9},'negativeNativePrivateLeaks':3,'nativeObservationProcesses':3,'nativeObservationCases':12,'nativePrivateCases':9,'nativePublicControls':3,'mainChatProcesses':1,'mainChatPhysicalCommands':['replaceText','clickId'],'rust':{'passed':545,'ignored':8,'fresh':False,'sourceAndBinaryUnchangedFromPreviousSeal':True},'typecheck':'passed','lint':'2changed TypeScript files passed','build':'tsc passed','audit':'passed','matrix':matrix,'openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'snapshotSourceCompiledAuditMatchPriorSeal':True,'firstFullSuiteFailedOnlyStaleInventory':True,'firstFullSuiteLog':'typescript-before-inventory-refresh.log','inventoryUpdatedThenFullSuiteRerun':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Only recognizable sensitive-field metadata/current trusted captures. Not universal unknown-secret/transform/network coverage or full2.6 acceptance. Host navigate parity and remaining purpose/destination channels still require review.','Native acquisition is real but model sink is in-memory, copy/export checks are admission gates, no actual provider/OS clipboard/PDF/file delivery. Prior class isolated replay is not predecessor application replay.','Mainchat uses controlled planner/reviewer/guidance/consent and hidden-renderer scheduling flags described in contract; no real-model/default UI acceptance.','Rust545/8ignored inherited only with verified unchanged source/binary.30/55 and18/32/13 unchanged;onlyQwen0.5B;no alternate download/cloud/account/staging/commit/signing/publication.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':seal['checks'],'changedSources':changed},indent=2))
