from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent
base=Path('openspec/changes/complete-agent-architecture')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=Path('docs/evidence/complete-agent-architecture/prolonged-planning-intervention/validation.json');old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
backups={'src/core/browser_task_runtime.ts':'runtime-before.ts','src/core/browser_manager.ts':'manager-before.ts','src/core/agent_world.ts':'world-before.ts','src/main/chat.ts':'chat-before.ts','src/agents/task_contracts.ts':'task-contracts-before.ts','src/tests/browser_task_runtime.test.ts':'runtime-tests-before.ts','src/scripts/smoke_human_activity_main.cjs':'producer-before.cjs'}
for p,b in backups.items():assert sha(root/b)==old['sourceSha256'][p],p
assert sha(root/'runtime-before.js')==old['compiledSha256']['dist/core/browser_task_runtime.js']
negative=read(root/'native-before/results.json');assert not negative['passed'] and negative['plannerRequests']==1
assert negative['frozenSha256']['dist/core/browser_task_runtime.js']==old['compiledSha256']['dist/core/browser_task_runtime.js']
assert sha(root/'producer-native-before.cjs')==negative['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
assert '1 failed' in (root/'unknown-dom-before.log').read_text()
failed=read(root/'final-1/planning/results.json');assert not failed['passed'] and failed['plannerRequests']==0 and failed['physicalEffects']==0
assert failed['failedCheckpoint']['payload']['state']['disposition']=='suspended'
config=read(root/'current-matrix/matrix-frozen-before-run.json');assert config['repetitions']==3 and len(config['mainModes'])==8
for p,h in config['producerSha256'].items():assert sha(p)==h,p
receipts=read(root/'current-matrix/matrix-receipts.json');assert len(receipts)==27
for row in receipts:
 assert row['producerExitCode']==0 and row['passed'] and row['frozenInputsUnchanged'] and row['removed'] and row['onlyOwnRoot'] and row['noOpenHandlesAtRemoval']
 r=read(root/'current-matrix'/row['label']/'results.json');assert r['passed'] and r['frozenInputsUnchanged']
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
 if row['label'].startswith('read-'):assert len(r['cases'])==5
 else:
  assert r['cleanShutdown'] and r['sameTaskAutomaticResume'] and r['budgetNeverReset'] and r['durableRendererDelivery']
  assert r['fixturePlannerAndAssessors'] and r['fixtureConsent'] and not r['manualOsUser'] and not r['modelInference']
  if r['mode']=='planning-dom-unknown':
   assert r['unknownDomResolvedGoalWithoutAgentAction'] and r['physicalEffects']==0 and r['plannerRequests']==1
for row in read(root/'additional-cleanup.json'):assert row['removed'] and row['onlyOwnRoot'] and row['noOpenHandlesAtRemoval'] and not Path(row['temporaryRoot']).exists()
log=(root/'typescript-current.log').read_text();assert re.search(r'Test Files\s+223 passed',log) and re.search(r'Tests\s+4201 passed',log)
for p in ['build-ts-current.log','typecheck-current.log','lint-current.log','script-syntax.log','diff.log']:assert not(root/p).read_text().strip(),p
assert 'not-attested' in(root/'audit.log').read_text() and read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'} and 'valid' in(root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
for p,h in old['sourceSha256'].items():
 if p.startswith('crates/') or p in ['Cargo.lock','Cargo.toml']:assert sha(p)==h,p
new=['src/core/planning_observation.ts','src/tests/planning_observation.test.ts','src/tests/agent_world.test.ts','src/scripts/verify_planning_observation_reads.cjs',str(base/'planning-dom-intervention-contract.md')]
sources={p:sha(p)for p in list(old['sourceSha256'])+new}
compiled={p:sha(p)for p in list(old['compiledSha256'])+['dist/core/planning_observation.js']}
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'7.1 partial: bounded host-only material page observation leases before/during/after textual planning, unknown-origin reconciliation and obsolete action/help rejection. Initial intermittent pre-planner suspension remains unresolved.',
 'previousValidation':str(prior),'previousValidationSha256':sha(prior),'contract':str(base/'planning-dom-intervention-contract.md'),
 'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,
 'changedPriorSources':[p for p,h in old['sourceSha256'].items()if sha(p)!=h], 'changedPriorCompiled':[p for p,h in old['compiledSha256'].items()if sha(p)!=h],
 'checks':{'typescript':{'passed':4201,'files':223,'newCases':22,'fresh':True},'nativeFinalMatrix':{'processes':27,'mainProcesses':24,'mainModes':8,'threePerMode':True,'componentProcesses':3,'casesPerComponent':5,'allExit0':True,'syntheticModelsReviewsConsentFocus':True},
 'unknownDom':{'processes':3,'oldInferenceCancelled':True,'noNativeActivityOrNavigationFabricated':True,'unknownProvenance':True,'zeroAutomatedActionsOrHttpEffects':True,'sameTaskBudgetAndDurableDelivery':True},
 'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True},'buildTs':'passed','typecheck':'passed','lint':{'errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'unresolvedCounterexamples':[str(root/'final-1/planning/results.json'),'docs/evidence/complete-agent-architecture/human-intervention-stage-matrix/cua-1/results.json'],
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'backupsMatchPriorSealedHashes':True,'newAgentWorldTestBeforeSnapshotNotPreviouslyTracked':True,'allFinalNativeSourcesAndCompiledMatchCurrent':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['No completion promotion:30/55,18/32/13,124scenarios/63criteria,not-attested. Initial pre-planner suspension and historical Mac-lock CUA case remain causally unresolved; later passing fixtures do not erase them.',
 'Periodic full observation has not passed resource or model-quality acceptance. Data absent from the collector is not universally observed. Fixture judgments are not real model/provider/platform/manual acceptance.',
 'First full TS run failed audit freshness, privacy wrapper argument arity and journal test deadline under concurrency. Wrapper fixed; journal passed unchanged in isolation and final full suite. Diagnostic14 overlapped a build and failed frozen integrity; excluded.',
 'No Qwen replacement/download, account/cloud/signing/publication/commit. Rust result inherited for identical sources/binary, not rerun.'],
 'sourceSha256':sources,'compiledSha256':compiled,'evidenceSha256':{str(p):sha(p)for p in root.rglob('*')if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':v['checks'],'progress':v['progress']},indent=2))
