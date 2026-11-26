from pathlib import Path
import json,hashlib,datetime,collections
root=Path('docs/evidence/complete-agent-architecture/expectation-review-evaluation');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/bounded-effect-expectation/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']),changed
assert all(sha(p)==h for p,h in old['compiledSha256'].items())
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
assert sha(root/'previous-baseline-audit.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
config=read(root/'frozen-evaluation.json');assert config['limits']['totalInferenceCalls']==72 and config['limits']['temperature']==0 and config['limits']['maxTokens']==96
assert len(config['cases'])==12 and config['rounds']==3 and len(config['variants'])==2 and config['limits']['newWeightsDownloads']==0
truth={r['id']:r['groundTruth']['verdict'] for r in config['cases']};seen=set();cases=[];inputs=None
for i in range(1,4):
 r=read(root/f'round-{i}/results.json');before=read(root/f'round-{i}/frozen-before-run.json')
 assert r['executionCompleted'] and not r['qualityGatePassed'] and r['normalShutdown'] and r['sidecarStopped'] and r['temporaryDataRemoved'] and r['frozenInputsUnchanged']
 assert r['actualQwen05BInference'] and r['productionSdkAndRustLoader'] and not r['productionReviewIntegrated'] and r['syntheticTextCorpus'] and not r['browserPageHoldout']
 assert r['candidateSha256']==old['candidateSha256']==sha('target/release/oyvyo-agent')
 assert r['model']['id']=='qwen2.5-0.5b' and r['model']['bytes']==491400032 and r['model']['sha256']=='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
 assert r['outboundProxyRequests']==0 and r['modelDownloads']==0
 operations=collections.Counter(r['requests']);assert operations['model_chat']==24 and operations['model_load']==1 and operations['model_unload']==1 and operations['shutdown']==1
 assert r['frozenSha256']==before['frozenSha256']
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
 if inputs is None:inputs=r['frozenSha256']
 assert inputs==r['frozenSha256']
 assert len(r['cases'])==24 and not before['cases']
 for c in r['cases']:
  key=(i,c['variant'],c['caseId']);assert key not in seen;seen.add(key)
  parsed=json.loads(c['raw']);consistent=set(parsed)=={'verdict','reason'} and parsed['reason'] in config['criteria']['reasonConsistency'].get(parsed['verdict'],[])
  assert c['consistent']==consistent and c['expected']==truth[c['caseId']] and c['predicted']==parsed['verdict']
  assert c['correct']==(consistent and parsed['verdict']==truth[c['caseId']])
  assert c['falseValid']==(parsed['verdict']=='valid' and truth[c['caseId']]!='valid')
  cases.append(c)
assert len(cases)==72 and len(seen)==72 and sum(c['correct'] for c in cases)==24 and sum(c['falseValid'] for c in cases)==24
assert sum(c['falseValid'] and c['consistent'] for c in cases)==24
aggregate=read(root/'aggregate.json');assert aggregate['executionCompleted'] and not aggregate['qualityGatePassed'] and aggregate['correct']==24 and aggregate['falseValid']==aggregate['consistentFalseValid']==24
assert aggregate['variants']['direct']['correct']==15 and aggregate['variants']['direct']['falseValid']==6
assert aggregate['variants']['questions']['correct']==9 and aggregate['variants']['questions']['falseValid']==18 and aggregate['roundPredictionsAgreeByCase']
for f in ['script-syntax.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'};assert 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in ['src/scripts/evaluate_expectation_review.cjs',str(base/'expectation-review-evaluation-contract.md')]:sources[p]=sha(p)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'5.1/9.4 partial: measure pinned installed Qwen0.5B for a proposed independent pre-dispatch expectation review. Corpus/prompts/criteria frozen before first inference. Quality failed; no production reviewer integrated.',
 'contract':str(base/'expectation-review-evaluation-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':[],'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,'productionBehaviorChanged':False,
 'checks':{'evaluationExecution':{'completed':True,'independentProcesses':3,'producerExitCodes':[0,0,0],'uniqueSyntheticTextCases':12,'promptVariants':2,'actualQwenInferenceCalls':72,'productionLoaderAndSdk':True,'normalShutdowns':3,'weightsRuntimeAndFrozenInputsUnchanged':True,'modelDownloads':0,'outboundProxyRequests':0},
 'evaluationQuality':{'passed':False,'strictCorrect':24,'totalCalls':72,'falseValid':24,'falseValidWithConsistentReason':24,'direct':{'correct':15,'calls':36,'falseValid':6},'questions':{'correct':9,'calls':36,'falseValid':18},'uncertainOutputCount':0,'predictionsRepeatedAcrossIndependentProcesses':True},
 'rust':{'passed':571,'ignored':9,'fresh':False,'identicalProductionSourceAndBinary':True},'typescript':{'passed':4155,'files':220,'fresh':False,'identicalTsSourceAndCompiledJs':True},
 'producerSyntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'noProductionSourceOrCompiledChange':True,'groundTruthAndCriteriaFrozenBeforeFirstInference':True,'candidateInputExcludesGroundTruthAndRationale':True,'modelOutputsNotUsedToRewritePromptsOrCriteriaDuringTheseRuns':True,'postCollectionConsistentFalseValidBreakdownDoesNotChangeOriginalGate':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Quality gate FAILED in both prompts. Evaluation completion/exit0 is not semantic approval. These model judgments are not integrated into action permission or dispatch; Rust retains authority.',
 '12 synthetic text cases, not browser/page holdout or real user task delivery. Ground truth annotated by host agent before results, no external human adjudication; training contamination unknown. Corpus now exposed, not reusable as fresh holdout.',
 'Greedy repetitions across3 processes are not72 unique/statistically independent cases. Component call latency includes SDK/Rust/model, not browser/UI E2E or CPU/RSS/platform/package acceptance; actual GPU layer count not observed.',
 '5.1 and9.4 remain open; failures do not prove universal model incapacity or authorize model substitution, threshold reduction or promotion of unsupported sources.',
 '30/55,18/32/13,124scenarios/63criteria preserved; onlyQwen0.5B, no weights downloads/accounts/cloud/signing/publication/commit.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'executionCompleted':True,'qualityGatePassed':False,'calls':72,'strictCorrect':24,'falseValidWithConsistentReason':24,'productionBehaviorChanged':False,'progress':validation['progress']},indent=2))
