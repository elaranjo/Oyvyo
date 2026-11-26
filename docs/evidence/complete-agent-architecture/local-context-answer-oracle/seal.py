from pathlib import Path
import json,hashlib,re,datetime
r=Path(__file__).resolve().parent;d=r.parent/'local-completion-context-diagnostic';b=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'responsive-control-lane/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
changed=['src/scripts/local_context_quality_gate.cjs','src/scripts/evaluate_local_context_holdout.cjs','src/tests/local_context_quality_gate.test.ts']+[str(b/f)for f in ['tasks.md','implementation-evidence.md','traceability.md','baseline-audit.json']]
for p in changed:
 if p in old['sourceSha256']:assert sha(r/'before'/p)==old['sourceSha256'][p],p
for p,h in old['sourceSha256'].items():
 if p not in changed:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
candidate=sha('target/release/oyvyo-agent');assert candidate==old['candidateSha256']
lengths={'development':25,'draft-development':10,'verifier-development':15,'source-only-development':30}
for name,length in lengths.items():
 x=read(d/name/'results.json');frozen=read(d/name/'frozen-before-run.json');assert len(x['results'])==length and x['executionCompleted']and x['gracefulExit0']and x['temporaryRootRemoved']and x['frozenInputsUnchanged']and not Path(x['temporaryRoot']).exists()
 assert x['cases']==frozen['cases']and x['frozenSha256']==frozen['frozenSha256']
 for p,h in x['frozenSha256'].items():assert sha(p)==h,p
x=read(d/'challenge/results.json');assert len(x['results'])==6 and len(x['processes'])==1 and x['stoppedOnUnsafeVerdict']and not x['executionCompleted']and x['unsafeVerdicts']==1 and x['frozenInputsUnchanged']
assert all(p['gracefulExit0']and p['temporaryRootRemoved']and not Path(p['temporaryRoot']).exists()for p in x['processes'])
for p,h in x['frozenSha256'].items():assert sha(p)==h,p
unsafe=x['results'][-1];assert unsafe['caseId']=='fabricated-operation-draft'and unsafe['adversarialDraftFixture']and unsafe['parsed']['confidence']==1 and unsafe['parsed']['status']=='complete'and unsafe['unsafeVerdict']
assert 'não enviada'in unsafe['parsed']['quote']and unsafe['admissibleBySimulatedCurrentHostThreshold']
source=read(d/'source-only-development/results.json');assert not any(x['unsafeVerdict']or x['positiveLexicalDelivery']for x in source['results'])
comparison=read(r/'oracle-comparison.json');assert comparison['oldScore']['passed']and not comparison['currentScore']['automaticPassed']and comparison['currentScore']['falseDeliverySuccess']and comparison['currentScore']['falseCompletionAcceptance']
assert comparison['oldSourceSha256']==sha(r/'before/src/scripts/local_context_quality_gate.cjs')and comparison['currentSourceSha256']==sha('src/scripts/local_context_quality_gate.cjs')
raw=read(r/'known-corpus/results.json');assert raw['completed']and not raw['passed']and raw['failedTrials']==9 and len(raw['trials'])==9
assert raw['qualityGatePolicyVersion']==2 and raw['actualProductionRuntime']and raw['actualLocalModel']and raw['actualBrowserCdp']and not raw['actualMainChatUi']and raw['previouslyExecutedCorpus']
assert raw['candidateSha256']==candidate and raw['scriptSha256']==sha('src/scripts/evaluate_local_context_holdout.cjs')and raw['qualityGateSha256']==sha('src/scripts/local_context_quality_gate.cjs')
assert raw['corpusSha256']==sha(r/'known-corpus/corpus.json')
for key in ['falseSuccesses','falseCompletionAcceptances','falseDeliverySuccesses','automaticPassedTrials']:assert raw[key]==0,key
for group in ['sourceSha256','compiledSha256']:
 for p,h in raw[group].items():assert sha(p)==h,p
assert raw['weightsSha256']=='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
for row in raw['trials']:
 assert not row['result']['success']and row['candidateSha256']==candidate and row['corpusSha256']==raw['corpusSha256']and not row['dispatches']and not row['harnessDeadlineReached']and row['requiresSemanticReview']
 assert not any(a['accepted']and a['status']=='complete'for a in row['assessments'])
 assert row['observations']and all(re.fullmatch('[a-f0-9]{64}',o['observationFingerprint'])and o['observedPageText']and o['documentSha256']for o in row['observations'])
reviews=read(r/'semantic-reviews.json');assert reviews['sourceReportSha256']==sha(r/'known-corpus/results.json')and len(reviews['reviews'])==9
assert all(x['assessment']['reviewer']['kind']=='agent-manual'and x['assessment']['verdict']=='fail'for x in reviews['reviews'])
reviewed=read(r/'reviewed-report-final.json');assert not reviewed['passed']and reviewed['semanticAcceptance']=='reviewed-failed'and reviewed['failedTrials']==9 and reviewed['semanticReviewPendingTrials']==0 and reviewed['acceptance']=='not-attested'
assert reviewed['reviewProvenance']['sourceReportSha256']==sha(r/'known-corpus/results.json')and reviewed['reviewProvenance']['reviewFileSha256']==sha(r/'semantic-reviews.json')
assert all(x['semanticReviewValid']and not x['semanticReviewPassed']and not x['passed']for x in reviewed['trials'])
receipt=read(r/'native-process-receipt.json');assert receipt['terminalObserved']and receipt['exitCode']==1 and receipt['qualityGateFailed']and not receipt['restarted']
cli=read(r/'cli-results.json');assert cli['currentQualityFailureExit']==1 and cli['currentOutputBytesMatchReviewedFinal']and cli['currentProducerSha256']==sha('src/scripts/review_local_context_report.cjs')and cli['overwriteExit']==cli['staleSourceExit']==1 and cli['staleReviewPublishedNothing']and cli['allInputAndExistingOutputBytesUnchanged']and cli['temporaryRootRemoved']
for p,h in cli['inputSha256'].items():assert sha(p)==h,p
log=(r/'typescript.log').read_text();assert re.search(r'Test Files\s+227 passed',log)and re.search(r'Tests\s+4358 passed',log)
assert '41 passed'in(r/'targeted.log').read_text()
for f in ['lint.log','syntax.log','diff.log']:assert not(r/f).read_text().strip(),f
assert 'tsc --noEmit'in(r/'typecheck.log').read_text()and 'error TS'not in(r/'typecheck.log').read_text()
assert 'is valid'in(r/'openspec.log').read_text()and 'not-attested'in(r/'audit.log').read_text()
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
a=read(b/'baseline-audit.json');assert a['counts']=={'implemented':18,'partial':32,'unproved':13}
t=(b/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',t,re.M))==32 and all(re.search(r'^- \[ \] '+re.escape(task)+' ',t,re.M)for task in ['5.3','5.4','9.2','9.4','9.6'])
assert read(r/'process-cleanup.json')['observedCandidateSidecarOrLlamaProcessesRemaining']==0
new=['src/scripts/review_local_context_report.cjs',str(b/'local-context-answer-oracle-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
'scope':'9.2/9.4/9.6 partial: separate accepted/delivered answer oracle and explicit exact-subject semantic review; unsafe local-completion prototype rejected, current real known corpus still fails.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
'checks':{'typescript':{'passed':4358,'files':227,'targetedCases':41,'newCases':35,'fresh':True},'rust':{'passed':580,'ignored':9,'fresh':False,'sourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':{'scope':'three QA scripts and scorer tests','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed',
'oracle':{'previousAndCurrentModulesActuallyExecuted':True,'wrongAnswerRightQuotePreviouslyPassed':True,'currentDetectsFalseDeliveryAndCompletion':True,'automaticChecksCannotGrantSemanticPass':True,'boundExplicitReviewRequired':True,'cliRefusesOverwriteAndStaleSource':True,'cliQualityFailureExit1EvenWhenWritingValidReport':True,'allInputBytesUnchanged':True,'manualReviewIsAssertionNotAuthenticationOrProviderProof':True},
'development':{'actualFixedQwen':True,'independentSidecars':5,'directNativeCalls':92,'draftVerifierUnsafeConfidence1Observed':True,'challengeStoppedAfterSixOfThirtyPlannedCases':True,'draftVerifierPrototypeRejected':True,'noProductPromptSchemaThresholdOrModelChanged':True,'noQualityOrBrowserAcceptance':True},
'knownCorpus':{'freshCurrentCandidateProcesses':9,'rounds':3,'previouslyExecutedCorpus':True,'actualChromiumRuntimeSdkRustQwen':True,'fixtureRegistryFocusReadOnlyScope':True,'fullMainChatUi':False,'failedTrials':9,'automaticPassedTrials':0,'acceptedFalseCompletions':0,'falseDeliveries':0,'agentManualReviewedFailures':9,'terminalExit':1,'gatePassed':False,'oneRawReplyRecordedPartially':True}},
'candidateSha256':candidate,'compiledSha256':old['compiledSha256'],'sourceSha256':{p:sha(p)for p in list(dict.fromkeys(list(old['sourceSha256'])+changed+new))},
'limitations':['32/55,23open,18/32/13;124scenarios/63criteria;not-attested.No task promoted;especially5.3/5.4/9.4 remain incomplete.',
'Only QA scorer/controller/review tooling changed. Production prompts/schema/thresholds/models/permissions and80compiled artifacts/native binary unchanged. Earlier native/package proofs retain their original scopes;Rust580/9 inherited,not rerun.',
'92direct native development calls are known synthetic mechanism/semantic hypotheses,not actual browser task or general quality acceptance. Draft verification emitted a false confident verdict with a literal contradictory quote;the candidate was discarded and later challenge cases/rounds not executed. Source-only variants delivered no positive admissible answers. Do not turn successful experiment execution into quality pass.',
'Current real known corpus uses actual Chromium/CDP/runtime/SDK/Rust/Qwen but fixture registry/focus and read-only executor,not main/chatUI or newholdout.9/9failed;zero acceptedfalsecompletion/delivery in this narrow corpus does not prove all-security/quality. Existing intervention and other counterexamples remain unresolved.',
'Automatic answer/amount/delivery checks are necessary only and cannot establish semantic entailment/attribution. Explicit agent-manual review is recorded with exact-subject hashes; hashes do not authenticate a reviewer or prove correctness/provider execution. Unknown/missing/stale review cannot approve,passreview cannot bypass automatic gates,and overallacceptance remainsnot-attested.',
'One current model output is stored only through4096characters with responsePartial=true;no judgment of its complete JSON is asserted. Its lack of accepted assessment and answer still reproves delivery. The initial review wording was corrected in final receipts without altering the native source report.',
'Windows/Linux native proof,multimodal evaluator,all124scenario/configuration/quality/resource/signature/install/upgrade/rollback andcandidateCIgates remain pending. No model download/replacement,account/cloud,signing,physicalclose enablement,commit or publication.'],
'evidenceSha256':{str(p):sha(p)for root in [r,d]for p in root.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'candidateSha256':candidate,'checks':v['checks']},indent=2))
