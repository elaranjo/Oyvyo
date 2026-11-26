from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent;base=Path('openspec/changes/complete-agent-architecture');diag=root.parent/'completion-quote-bound-diagnostic'
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=root.parent/'completion-text-privacy/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,backup in [('src/core/completion_schema.ts','schema-before.ts'),('src/tests/completion_schema.test.ts','schema-tests-before.ts')]:assert sha(root/backup)==old['sourceSha256'][p],p
assert sha(root/'schema-before.js')==old['compiledSha256']['dist/core/completion_schema.js']
assert sha(root/'baseline-audit-before.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
for p,h in old['sourceSha256'].items():
 if(p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p not in ['src/core/completion_schema.ts','src/tests/completion_schema.test.ts']:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():
 if p!='dist/core/completion_schema.js':assert sha(p)==h,p
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
controls=[(diag,'probe-quote-bound.cjs',6),(diag/'clarification','probe-clarification.cjs',6),(diag/'answer-only','probe-answer-only.cjs',3),(diag/'long-context','probe.cjs',2)]
for folder,producer,n in controls:
 d=read(folder/'results.json');assert d['executionCompleted']and d['gracefulExit0']and d['temporaryRootRemoved']and d['frozenInputsUnchanged']and len(d['results'])==n and not Path(d['temporaryRoot']).exists()
 for p,h in d['frozenSha256'].items():
  replacement=diag/producer if Path(p).name=='probe.cjs' else root/'schema-before.ts'if p=='src/core/completion_schema.ts'else root/'schema-before.js'if p=='dist/core/completion_schema.js'else p
  assert sha(replacement)==h,(p,replacement)
d=read(diag/'long-context/results.json');assert not d['results'][0]['jsonClosed']and d['results'][1]['jsonClosed']and d['results'][1]['answerContainsExpected'];assert len(d['results'][1]['parsed']['quote'])<=512
r=read(root/'known-corpus/results.json');assert r['completed']and r['previouslyExecutedCorpus']and r['actualLocalModel']and r['actualProductionRuntime']and r['actualBrowserCdp']and not r['actualMainChatUi']and len(r['trials'])==9
assert r['falseSuccesses']==0 and r['falseCompletionAcceptances']==0 and r['falseDeliverySuccesses']==0
for p,h in r['sourceSha256'].items():assert sha(p)==h,p
for p,h in r['compiledSha256'].items():assert sha(p)==h,p
assert r['candidateSha256']==old['candidateSha256']and r['weightsSha256']=='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
assert sha(root/'known-corpus/corpus.json')==sha(root.parent/'completion-answer-runtime/local-repeat/corpus.json')
log=(root/'typescript.log').read_text();assert re.search(r'Test Files\s+225 passed',log)and re.search(r'Tests\s+4293 passed',log)
assert '25 passed'in(root/'schema-tests.log').read_text()
for p in ['build.log','lint.log','diff.log']:assert not(root/p).read_text().strip(),p
assert 'error TS'not in(root/'typecheck.log').read_text()and 'tsc --noEmit'in(root/'typecheck.log').read_text()
assert 'not-attested'in(root/'audit.log').read_text()and 'is valid'in(root/'openspec.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
tasks=(base/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==31
new=[str(base/'local-completion-quote-budget-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'5.3/5.4 partial: bound local generated quote at512characters, preserving source/read/answer context; no new completion or semantic authority.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
'checks':{'typescript':{'passed':4293,'files':225,'newCases':3,'fresh':True},'schemaTests':25,'typecheck':'passed','buildTs':'passed','buildPreload':'passed','lint':{'scope':'schema and schema tests','errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','developmentControls':{'processes':4,'calls':17,'realQwen05B':True,'samePinnedWeights':True,'browserOrSemanticAcceptance':False,'longContextBaselineJsonOpen':True,'boundedQuoteClosesJsonAndContainsObservedFact':True,'shortControlsStillPending':True,'promptAndAnswerOnlyVariantsNotApplied':True},'knownCorpus':{'processExitCode':read(root/'process-receipt.json')['exitCode'],'trials':9,'failedTrials':r['failedTrials'],'falseSuccesses':r['falseSuccesses'],'falseCompletionAcceptances':r['falseCompletionAcceptances'],'falseDeliverySuccesses':r['falseDeliverySuccesses'],'passed':r['passed'],'actualQwenRustRuntimeBrowserCdp':True,'actualMainChatUi':False,'previouslyExecutedCorpus':True,'qualityGateUnchanged':True},'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
'candidateSha256':old['candidateSha256'],'compiledSha256':{p:sha(p)for p in old['compiledSha256']},'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
'limitations':['31/55,24open,18/32/13,124scenarios/63criteria,not-attested. No task promoted;5.3/5.4/9.4 remain open.','Quote budget closes a demonstrated output-exhaustion path, not semantic verification, general answer/synthesis quality or acceptance of irrelevant citations. One long-context comparative trial is development evidence, not statistical performance proof.','The 17 direct-SDK diagnostic calls have simplified prompts, public known inputs and one round per combination; they are not production runtime/UI/holdout acceptance. Production known-corpus repeat is separately reported and may remain failed.','Previously sealed production/native/UI results retain their original scope. Rust sources/binary unchanged, suite inherited not renewed. No Windows/Linux host or real multimodal evaluator authorized/available. Qwen0.5B preserved. No download,cloud,signing,publication or commit.'],
'evidenceSha256':{str(p):sha(p)for directory in [root,diag]for p in directory.rglob('*')if p.is_file()and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':v['checks'],'progress':v['progress']},indent=2))
