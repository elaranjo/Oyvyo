from pathlib import Path
import json, hashlib, re, datetime

root=Path('docs/evidence/complete-agent-architecture/prolonged-planning-intervention');base=Path('openspec/changes/complete-agent-architecture')
prior=Path('docs/evidence/complete-agent-architecture/human-intervention-stage-matrix/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
expected=['src/core/browser_task_runtime.ts','src/tests/browser_task_runtime.test.ts','src/scripts/smoke_human_activity_main.cjs']+[str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]
assert changed==sorted(expected),changed
compiled=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled==['dist/core/browser_task_runtime.js'],compiled
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('runtime-before.ts','src/core/browser_task_runtime.ts'),('runtime-tests-before.ts','src/tests/browser_task_runtime.test.ts'),('producer-before.cjs','src/scripts/smoke_human_activity_main.cjs'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source],snapshot
assert sha(root/'runtime-before.js')==old['compiledSha256']['dist/core/browser_task_runtime.js']
def check_prolonged(report):
 assert report['passed'] and report['cleanShutdown'] and report['frozenInputsUnchanged'] and report['prolongedMode'] and not report['nativeComputerUseInput'] and not report['manualOsUser']
 assert report['sameTaskAutomaticResume'] and report['budgetNeverReset'] and report['userResolvedGoalWithoutAgentAction'] and report['durableRendererDelivery']
 assert report['physicalEffects']==1 and report['effectControls']==['open'] and report['after']['payload']['state']['budget']['action_used']==0
 assert report['before']['taskId']==report['after']['taskId'] and report['after']['payload']['history']['observation_generation']>report['before']['payload']['history']['observation_generation']
 assert report['prolongedDown']['isInteracting'] and not report['prolongedRelease'].get('isInteracting') and report['prolongedRelease']['lastAt']>report['prolongedDown']['lastAt']
 streams=report['plannerStreams'];assert len(streams)==3 and all(s['closedAt'] is not None for s in streams)
 assert streams[0]['closedAt']-streams[0]['requestedAt']>=84000
 assert streams[1]['closedAt']>=report['prolongedDown']['lastAt'] and streams[2]['requestedAt']>=report['prolongedRelease']['lastAt']+800
 assert report['afterProlongedInput']['sequence']>report['prolongedRelease']['sequence'] and streams[2]['closedAt']>=report['afterProlongedInput']['lastAt']
 before=report['before']['payload']['state']['budget'];after=report['after']['payload']['state']['budget']
 assert before['action_limit']==after['action_limit'] and before['planning_limit']==after['planning_limit'] and after['planning_used']>=report['beforeProlongedInput']['payload']['state']['budget']['planning_used']
 return streams
controls=[]
for name,producer,delay,after_delay in [('round-1','producer-round-1.cjs',90000,0),('long-gap-1','producer-long-before-fix.cjs',140000,12000)]:
 r=read(root/name/'results.json');streams=check_prolonged(r)
 assert sha(root/producer)==r['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
 assert r['frozenSha256']['src/core/browser_task_runtime.ts']==old['sourceSha256']['src/core/browser_task_runtime.ts'] and r['frozenSha256']['dist/core/browser_task_runtime.js']==old['compiledSha256']['dist/core/browser_task_runtime.js']
 if after_delay:assert r['prolongedWaitMs']==delay and r['prolongedAfterResumeMs']==after_delay and streams[2]['closedAt']-streams[2]['requestedAt']>=after_delay
 controls.append({'name':name,'prolongedWaitMs':delay,'afterResumeDelayMs':after_delay,'passed':True,'oldRuntime':True})
assert re.search(r'Tests\s+3 failed', (root/'preparation-before.log').read_text())
assert 'called 1 times' in (root/'preparation-before.log').read_text()
assert re.search(r'Tests\s+3 passed', (root/'preparation-after.log').read_text())
bad=read(root/'admission-development/results.json');assert not bad['passed'] and 'planning_used>0' in bad['failure']
assert sha(root/'producer-admission-initial.cjs')==bad['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
config=read(root/'matrix-frozen-before-run.json');assert config['repetitions']==3 and len(config['modes'])==6 and config['prolongedWaitMs']==140000 and config['afterResumedPlanningBeforeClickMs']==12000
assert config['producerSha256']==sha('src/scripts/smoke_human_activity_main.cjs') and config['runtimeSourceSha256']==sha('src/core/browser_task_runtime.ts') and config['runtimeCompiledSha256']==sha('dist/core/browser_task_runtime.js')
receipts=read(root/'matrix-receipts.json');assert len(receipts)==18
for repetition in range(1,4):
 for mode in config['modes']:
  r=read(root/f'final-{repetition}'/mode/'results.json')
  assert r['passed'] and r['cleanShutdown'] and r['frozenInputsUnchanged'] and r['actualMainTask'] and r['sameTaskAutomaticResume'] and r['budgetNeverReset'] and r['durableRendererDelivery']
  assert r['fixturePlannerAndAssessors'] and r['fixtureConsent'] and r['fixtureNativeFocusAndOcclusionFlags'] and not r['modelInference'] and not r['manualOsUser']
  for p,h in r['frozenSha256'].items():assert sha(p)==h,p
  if mode=='prolonged-planning':
   streams=check_prolonged(r);assert r['prolongedWaitMs']==140000 and r['prolongedAfterResumeMs']==12000 and streams[2]['closedAt']-streams[2]['requestedAt']>=12000
  elif mode=='planning-admission':
   assert r['oldPlanningNeverAdmitted'] and r['plannerRequests']==1 and r['before']['payload']['state']['budget']['planning_used']==0 and r['preparationBoundary']['conditionInjectsNativeInputOnly']
   assert r['firstPlannerCheckpoint']['payload']['history']['observation_generation']>r['before']['payload']['history']['observation_generation']
  elif mode=='execution':assert r['originalPressPrevented'] and r['presses']==['confirm'] and r['effectControls']==['confirm']
  elif mode.startswith('assessment-'):assert r['assessmentStreamClosed'] and r['assessmentCancelledBeforeReobservation'] and r['noAdditionalActionAfterIntervention']
  else:assert r['originalPlanningCancelledBeforeAction']
for row in receipts:
 assert row['producerExitCode']==0 and row['passed'] and row['cleanShutdown'] and row['frozenInputsUnchanged'] and row['removed'] and row['onlyOwnRoot'] and row['noOpenHandlesAtRemoval'] and not Path(row['temporaryRoot']).exists()
for row in read(root/'additional-cleanup.json'):
 assert row['terminalVerifiedByTool'] and row['removed'] and row['onlyOwnRoot'] and row['noOpenHandlesAtRemoval'] and not Path(row['temporaryRoot']).exists()
 assert row['producerExitCode']==(1 if row['producer']=='admission-development' else 0)
ts=(root/'typescript.log').read_text();assert re.search(r'Test Files\s+222 passed',ts) and re.search(r'Tests\s+4179 passed',ts)
for p in ['build-ts.log','typecheck.log','lint.log','script-syntax.log','diff.log']:assert not (root/p).read_text().strip(),p
assert 'not-attested' in (root/'audit.log').read_text() and read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'} and 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
contract=str(base/'prolonged-planning-intervention-contract.md');sources={p:sha(p) for p in old['sourceSha256']};sources[contract]=sha(contract)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'7.1 partial: bounded current-context check immediately before SDK planning admission, shared with timer; old human/unknown/inactive preparation cases reproduced, no obsolete RPC after fix. Prolonged85s-provider-timeout controls and exact-current-stream cancellation, same-task resumption. Original Mac-lock CUA failure remains causally unresolved.',
 'contract':contract,'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':compiled,'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4179,'files':222,'newCases':3,'fresh':True},'oldAdmissionFailuresReproduced':3,'targetedAdmissionAfter':3,
  'nativeFinalMatrix':{'processes':18,'modes':6,'threePerMode':True,'actualMainTaskProcesses':18,'allExit0':True,'syntheticModelsReviewsConsentFocus':True},
  'prolongedControlsBeforeFix':controls,'nativeAdmission':{'processes':3,'oldProposalNeverRequested':True,'firstActualPlannerUsesNewerObservation':True,'nativeInputOnlyTimingFixture':True},
  'prolongedAfterFix':{'processes':3,'delayMs':140000,'afterResumeDelayMs':12000,'firstActualProviderTimeoutAtLeastMs':84000,'eachNextExactStreamClosed':True,'sameTaskAndBudget':True,'userResolvedGoalWithZeroAutomatedActions':True},
  'originalMacLockCuaCounterexample':{'preserved':True,'causallyResolved':False,'controlledTimingFailureNotReproduced':True},
  'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True},'buildTs':'passed','typecheck':'passed','lint':{'errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'controlProducerVersionsPreserved':True,'initialProbeBudgetAssertionErrorPreservedAndCorrectedToZeroBeforeSdk':True,'allFinalNativeSourcesAndCompiledMatchCurrent':True,'admissionFixNotClaimedAsCauseOrSolutionOfOriginalCuaFailure':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['Original CUA first attempt with Mac lock/unlock, long wait and concurrent service timeouts remains unresolved. Timing/provider-timeout controls passing do not erase it or prove its cause. 7.1/8.3/9.3 remain open; unknown DOM changes without native input/navigation are not universally attested.',
  'New prolonged cases use native Electron input/focus fixtures and do not control or measure host lock state. No CUA/manual input, actual OS lock injection, real model judgment, real provider or installed/platform/resource acceptance.',
  'Guard can revoke admission and preserve the existing barrier; it grants no authority, resets no budget and changes no deadline. Native breakpoint only injects input/reads checkpoint; no production return is substituted.',
  '30/55,18/32/13,124scenarios/63criteria remain. Qwen0.5B only, no model download/replacement, accounts/cloud/signing/publication/commit. Rust result inherited for identical sources/binary, not rerun.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':validation['checks'],'progress':validation['progress']},indent=2))
