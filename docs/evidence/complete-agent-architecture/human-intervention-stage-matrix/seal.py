from pathlib import Path
import hashlib, json, re, datetime

root=Path('docs/evidence/complete-agent-architecture/human-intervention-stage-matrix')
base=Path('openspec/changes/complete-agent-architecture')
prior=Path('docs/evidence/complete-agent-architecture/window-chrome-intervention/validation.json')
read=lambda p:json.loads(Path(p).read_text())
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
expected=['src/main/tabs.ts','src/tests/chat_abort_and_ui_feedback.test.ts','src/scripts/smoke_human_activity_main.cjs']+[str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]
assert changed==sorted(expected),changed
compiled=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h)
assert compiled==['dist/main/tabs.js'],compiled
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('tabs-before.ts','src/main/tabs.ts'),('chat-tests-before.ts','src/tests/chat_abort_and_ui_feedback.test.ts'),('producer-before.cjs','src/scripts/smoke_human_activity_main.cjs'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source],snapshot
assert sha(root/'tabs-before.js')==old['compiledSha256']['dist/main/tabs.js']
before=read(root/'before-probe-refresh/results.json')
assert not before['passed'] and 'idleForMs' in before['failure']
assert sha(root/'producer-before.cjs')==before['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
development=read(root/'chrome-development/results.json')
assert not development['passed'] and not development['chromeHeld']['pageFocused'] and not development['chromeHeld']['shellFocused'] and development['chromeHeld']['activity']['isInteracting']
assert sha(root/'producer-chrome-initial.cjs')==development['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
assert sha(root/'producer-chrome-development-2.cjs')==read(root/'chrome-development-2/results.json')['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
initial=read(root/'initial-matrix-shutdown-error/native-keyboard/results.json')
incident=read(root/'initial-matrix-exception.json')
assert initial['passed'] and incident['nativeAlertDismissedViaCUA'] and incident['reportPassedAfterOperatorRecoveryIsExcluded'] and not incident['acceptedPositive']
assert sha(root/'producer-matrix-initial.cjs')==initial['frozenSha256']['src/scripts/smoke_human_activity_main.cjs']
assert initial['frozenSha256']['src/main/tabs.ts']==old['sourceSha256']['src/main/tabs.ts']
config=read(root/'matrix-frozen-before-run.json')
assert config['repetitions']==3 and len(config['modes'])==17 and config['producerSha256']==sha('src/scripts/smoke_human_activity_main.cjs')
receipts=read(root/'matrix-receipts.json');assert len(receipts)==51
task_processes=0
for repetition in range(1,4):
 for mode in config['modes']:
  r=read(root/f'round-{repetition}'/mode/'results.json')
  assert r['passed'] and r['cleanShutdown'] and r['frozenInputsUnchanged'] and r['mode']==mode
  assert r['fixturePlannerAndAssessors'] and r['fixtureConsent'] and r['fixtureNativeFocusAndOcclusionFlags'] and r['probeUncaughtExceptionExitCode']==87
  assert not r['manualOsUser'] and not r['modelInference'] and not r['packagedApp'] and r['acceptance']=='not-attested'
  for p,h in r['frozenSha256'].items():assert sha(p)==h,p
  task_processes+=int(r['actualMainTask'])
  if r['actualMainTask']:assert r['sameTaskAutomaticResume'] and r['budgetNeverReset'] and r['durableRendererDelivery'] and r['physicalEffects']==1
  if mode.endswith('execution'):assert r['originalPressPrevented'] and r['presses']==['confirm'] and r['effectControls']==['confirm']
  if mode.startswith('chrome-') and mode!='chrome-execution':
   assert r['parentObservedHoldMs']>=1250 and r['noFocusOrMutationWhileChromeHeld'] and r['chromeHeld']['activity']['isInteracting'] and not r['chromeHeld']['pageFocused'] and not r['chromeHeld']['pageFocusEvents']
   assert not r['chromeRelease'].get('isInteracting') and r['chromeRelease']['idleForMs']<100 and not r['chromeHoldUi']['abortDisabled']
   assert r['correlatedWaitAndResume']
assert task_processes==39
for row in receipts:
 assert row['producerExitCode']==0 and row['passed'] and row['cleanShutdown'] and row['frozenInputsUnchanged'] and row['onlyOwnRoot'] and row['removed'] and row['noOpenHandlesAtRemoval'] and not Path(row['temporaryRoot']).exists()
cua_config=read(root/'cua-frozen-before-run.json')
assert cua_config['repetitions']==3 and cua_config['producerSha256']==sha('src/scripts/smoke_human_activity_main.cjs')
holds=[]
for i in range(1,4):
 r=read(root/f'cua-fresh-{i}/results.json');holds.append(r['heldDurationMs'])
 assert r['passed'] and r['cleanShutdown'] and r['frozenInputsUnchanged'] and r['nativeComputerUseInput'] and r['actualMainTask']
 assert r['sameTaskAutomaticResume'] and r['budgetNeverReset'] and r['durableRendererDelivery'] and r['userResolvedGoalWithoutAgentAction']
 assert r['heldDurationMs']>=1200 and r['noPlanningDuringHeldInput'] and not r['planningDuringHold'] and not r['planningBeforeReleasedQuiet']
 assert r['before']['taskId']==r['after']['taskId'] and r['after']['payload']['state']['budget']['action_used']==0 and r['physicalEffects']==1 and r['effectControls']==['open']
 assert r['correlatedWaitAndResume'] and r['after']['payload']['history']['user_assisted']
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
 ack=read(root/f'cua-fresh-{i}/cua-finish.json');assert ack['stopButtonRemoved'] and ack['instructionFieldRestored'] and ack['receipt']=='PUBLIC_ACTIVITY_RECEIPT' and ack['observedVia']=='CUA AX'
failed=read(root/'cua-1/results.json')
assert not failed['passed'] and 'Observation timed out' in failed['failure'] and failed['heldDurationMs']==1805 and failed['noPlanningDuringHeldInput'] and not failed['planningBeforeReleasedQuiet']
assert failed['physicalEffects']==1 and failed['failedCheckpoint']['payload']['state']['budget']['action_used']==0 and failed['failedCheckpoint']['payload']['state']['disposition']=='suspended'
assert failed['failedCheckpoint']['payload']['state']['budget']['planning_used']>=failed['before']['payload']['state']['budget']['planning_used']
assert 'Sidecar request timed out' in (root/'cua-1/app.log').read_text()
for row in read(root/'additional-cleanup.json'):assert row['removed'] and row['terminalVerifiedByTool'] and row['noOpenHandlesAtRemoval'] and row['onlyOwnRoot'] and not Path(row['temporaryRoot']).exists()
ts=(root/'typescript.log').read_text();assert re.search(r'Test Files\s+222 passed',ts) and re.search(r'Tests\s+4176 passed',ts)
assert re.search(r'Tests\s+44 passed',(root/'input-targeted.log').read_text())
for file in ['build-ts.log','typecheck.log','script-syntax.log','diff.log']:assert not (root/file).read_text().strip(),file
assert '0 errors, 8 warnings' in (root/'lint.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'} and 'not-attested' in (root/'audit.log').read_text() and 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
contract=str(base/'human-intervention-stage-matrix-contract.md')
sources={p:sha(p) for p in old['sourceSha256']};sources[contract]=sha(contract)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'7.1 partial: fix late blur/input access to retired view getter; refresh native stage matrix and CUA hold/user-resolved goal. Long-wait/Mac-lock intervention failure is retained unresolved, so no closure or scope reduction.',
 'contract':contract,'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':compiled,'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4176,'files':222,'newCases':1,'fresh':True},'inputTargeted':{'passed':44,'files':2},
  'nativeStageMatrix':{'modes':17,'processes':51,'actualMainTaskProcesses':39,'syntheticActionScopeProcesses':12,'allExit0WithoutOperatorRecovery':True,'threePerMode':True,'fixtureModelsReviewsConsentFocus':True},
  'cuaNativeInput':{'positiveProcesses':3,'actualHeldMs':holds,'zeroAutomatedActions':True,'sameTaskBudgetAndDurableDelivery':True,'visibleReceiptReplyIdleUiVerifiedViaAx':True,'fixtureModels':True,'manualHuman':False,'allExit0':True},
  'longWaitCuaFailure':{'preserved':True,'resolved':False,'failedCheckpointSuspended':True,'physicalEffect':1,'automatedActions':0,'falseSuccess':False,'causalityNotEstablished':True},
  'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True},'buildTs':'passed','typecheck':'passed','lint':{'errors':0,'warnings':8,'inheritedTabsDirectiveWarnings':True},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'firstElapsedMetadataAssertionFailurePreserved':True,'firstChromeOsFocusAssumptionFailurePreserved':True,'firstFocusedBlurExceptionAndOperatorRecoveredReportExcluded':True,'firstCuaLongWaitFailureDoesNotBecomeProductAcceptance':True,'chromeDevelopment2ProducerReconstructedAndVerifiedAgainstFrozenHash':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['7.1/8.3/9.3 remain open. First CUA attempt included Mac lock, no initial H events, user-confirmed unlock, provider/profile/session/Laya timeouts and failed automatic completion within observation budget. Causality remains unproved; new positive cases do not erase it.',
  'Native matrix uses fixture judgments/consent/focus/occlusion. CUA is actual automated computer input, not a manual operator or real model quality. Native shell OS focus was not presumed; page-refocus absence and held snapshots are measured separately.',
  'Only scoped hold/receipt/answer/idle UI was visually/AX checked, not full UI/settings9.3/8.3, all gestures/dialogs, resource baseline or installed/platform acceptance.',
  '30/55,18/32/13,124scenarios/63criteria preserved. Qwen0.5B only; no alternative weights/download, cloud accounts/signing/publication/commit. Rust test result inherited, not rerun.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':validation['checks'],'progress':validation['progress']},indent=2))
