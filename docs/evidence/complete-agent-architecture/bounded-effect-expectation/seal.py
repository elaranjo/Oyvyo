from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/bounded-effect-expectation');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/windows-worker-jobs/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['crates/oyvyo-agent-sidecar/src/main.rs']+[str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled==['target/release/oyvyo-agent'],compiled
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('main-before.rs','crates/oyvyo-agent-sidecar/src/main.rs'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source]
assert sha('Cargo.lock')==old['sourceSha256']['Cargo.lock']
before=read(root/'before/results.json');assert not before['passed'] and before['normalShutdown'] and before['temporaryDataRemoved']
assert len(before['cases'])==8 and all(c['admitted'] for c in before['cases'] if not c['allowed'])
assert sum(not c['allowed'] and c['admitted'] for c in before['cases'])==5
assert sha(root/'producer-before.cjs')==before['frozenSha256']['src/scripts/verify_bounded_effect_expectation.cjs']
assert before['frozenSha256']['target/release/oyvyo-agent']==old['candidateSha256']
for i in range(1,4):
 r=read(root/f'after-{i}/results.json');assert r['passed'] and r['normalShutdown'] and r['temporaryDataRemoved'] and r['browserDispatches']==0
 assert r['actualSdkRust'] and r['syntheticPlanner'] and not r['modelInference'] and len(r['cases'])==8
 for c in r['cases']:
  assert c['passed']
  if c['allowed']:assert c['admitted'] and c['actionAndExpectedIdentical'] and c['expectedScalars']<=160
  else:assert not c['admitted'] and c['stepCount']==0 and c['state']=='Suspended' and c['providerCalls']==3
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
assert 'cannot add' in (root/'rust-initial-test-string-error.log').read_text()
assert 'test result: FAILED' in (root/'rust-initial-context-regression.log').read_text()
main_before=(root/'main-before.rs').read_text();main=Path('crates/oyvyo-agent-sidecar/src/main.rs').read_text()
assert 'thought must state a short observable expected effect.' in main_before and 'thought: public observable effect, <=160 characters.' in main
assert len('thought: public observable effect, <=160 characters.')==52 and len('thought must state a short observable expected effect.')==54
rust=(root/'rust-full.log').read_text();counts=[tuple(map(int,x)) for x in re.findall(r'test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;',rust)]
assert sum(x[0] for x in counts)==571 and sum(x[1] for x in counts)==9,counts
assert '8 passed; 0 failed; 0 ignored' in (root/'rust-targeted.log').read_text()
for p,h in read(root/'targeted-frozen.json').items():assert sha(p)==h,p
protocol=[json.loads(l) for l in (root/'roundtrip.log').read_text().splitlines() if l.startswith('{')][-1]
assert protocol['proof']=='native-sdk-contract-roundtrip' and len(protocol['operations'])==24 and protocol['qualityAcceptance']=='not-attested'
assert 'agent_effect_assessment_accepted' in protocol['operations']['agent_effect_assessment'] and 'agent_rejected' in protocol['operations']['agent_effect_assessment']
initial=read(root/'main-chat/results.json');assert not initial['passed'] and initial['fixtureErrors']
final=read(root/'main-chat-final/results.json');assert final['passed'] and final['closedAndCleaned'] and final['physicalCommands']==['replaceText','clickId'] and final['effectAssessments']==2 and not final['fixtureErrors']
for p,h in read(root/'main-chat-final/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
flags=read(root/'main-chat-config.json');assert len(flags['fixtureHiddenRendererFlags'])==3 and not flags['fullRenderedProductUiClaim']
assert 'Finished' in (root/'build-rust.log').read_text()
for f in ['rust-format.log','script-syntax.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'};assert 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in ['crates/oyvyo-agent-sidecar/src/effect_expectation.rs','src/scripts/verify_bounded_effect_expectation.cjs',str(base/'bounded-effect-expectation-contract.md')]:sources[p]=sha(p)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'5.1 partial: validate the full sanitized expectation under the actual160Unicode-scalar bound before enqueue, reject expansion/truncation and duplicate-only/public-placeholder lexical evidence; use identical sanitized thought and expected_outcome.',
 'contract':str(base/'bounded-effect-expectation-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':compiled,'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':False,
 'checks':{'rust':{'passed':571,'ignored':9,'fresh':True,'newCases':8},'targeted':{'passed':8,'fresh':True},
 'nativeSdk':{'processes':3,'casesPerProcess':8,'oldInvalidAdmissionsReproduced':5,'rejectedBeforeEnqueue':5,'positiveControls':3,'syntheticPlanner':True,'modelInference':False,'browserExecution':False,'normalShutdown':True},
 'nativeContractRoundtrip':{'operations':24,'producerExitCode':0,'syntheticReceipts':True,'consumedOnceReplayRejected':True},
 'nativeChatChromium':{'processes':1,'producerExitCode':0,'physicalCommands':2,'effectAssessments':2,'syntheticPlannerReviewerGuidanceConsent':True,'fixtureFlags':flags['fixtureHiddenRendererFlags'],'renderedMainUi':False},
 'typescript':{'passed':4155,'files':220,'fresh':False,'sameTsSourceAndJsCompiledAsPredecessor':True,'doesNotRenewPriorNativeCandidateProof':True},
 'releaseBuild':'passed','newRustFormatting':'passed','producerSyntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'beforeSnapshotsMatchPredecessor':True,'oldProducerSnapshotMatchesFrozenHistoricalRun':True,'initialTestHelperCompileFailurePreserved':True,'initialContextBudgetRegressionPreservedAndFixedByShorterInstructionNotWeakerCriteria':True,'initialUnflaggedHiddenRendererFailurePreservedAndExcludedFromPass':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Lexical shape/privacy checks do not establish semantic validity or rejection of all contextual paraphrases/tautologies. Full5.1 criterion review remains open, as do5.2-5.4 and real quality9.4-9.6.',
 'SDK cases use loopback fixture planner with no browser execution. Roundtrip uses synthetic operational receipts. Main/chat regression uses actual Chromium input but simulated semantic judgments/consent and explicit hidden-renderer flags; no rendered main UI or manual OS focus proof.',
 'Real Qwen0.5B/ShowUI/Laya inference, resource bounds, Windows/Linux native execution and signed installed distribution are not proved for this rebuilt candidate by these tests. Existing source-only/hash matches do not renew historical runtime acceptance.',
 'The existing sanitizer detects selected token shapes, not every secret.160Unicode scalars is the current host contract; overlong or sanitizer-expanded proposals must be repaired, not silently shortened.',
 '30/55,18/32/13,124scenarios/63criteria preserved; no model substitution/download, accounts/cloud/signing/publication/commit.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':validation['checks'],'candidate':validation['candidateSha256']},indent=2))
