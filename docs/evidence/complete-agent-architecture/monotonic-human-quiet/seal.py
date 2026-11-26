from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/monotonic-human-quiet');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/expectation-review-evaluation/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
expected=['src/main/tabs.ts','src/core/browser_task_runtime.ts','src/core/agent_pointer_input.ts','src/tests/browser_task_runtime.test.ts','src/tests/agent_pointer_input.test.ts']+[str(base/p) for p in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]
assert changed==sorted(expected),changed
compiled=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled==sorted(['dist/main/tabs.js','dist/core/browser_task_runtime.js','dist/core/agent_pointer_input.js']),compiled
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source in [('tabs-before.ts','src/main/tabs.ts'),('runtime-before.ts','src/core/browser_task_runtime.ts'),('pointer-before.ts','src/core/agent_pointer_input.ts'),('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:assert sha(root/snapshot)==old['sourceSha256'][source]
initial=read(root/'before/results.json');assert not initial['passed'] and not initial['cases'] and 'setCanvasBounds' in initial['error']
assert sha(root/'producer-initial-canvas.cjs')==initial['frozenSha256']['src/scripts/verify_monotonic_human_quiet.cjs']
before=read(root/'before-final/results.json');assert not before['passed'] and before['frozenInputsUnchanged'] and len(before['cases'])==3
assert sha(root/'producer-keyboard.cjs')==before['frozenSha256']['src/scripts/verify_monotonic_human_quiet.cjs']
for p in ['src/main/tabs.ts','src/core/browser_task_runtime.ts']:assert before['frozenSha256'][p]==old['sourceSha256'][p]
for p in ['dist/main/tabs.js','dist/core/browser_task_runtime.js']:assert before['frozenSha256'][p]==old['compiledSha256'][p]
a,b,c=before['cases'];assert a['passed'] and not b['passed'] and b['pendingAtBound'] and b['explicitProbeCancellationAfterBound'] and b['wallTimeFutureAfterRelease'] and not c['passed'] and c['elapsedAfterObservedReleaseMs']<750
mid=read(root/'pointer-before/results.json');assert not mid['passed'] and mid['frozenInputsUnchanged'] and len(mid['cases'])==5
assert all(c['passed'] for c in mid['cases'][:3]);assert mid['cases'][3]['activitySequenceDelta']==0 and mid['cases'][4]['activitySequenceDelta']==1
assert mid['frozenSha256']['src/core/agent_pointer_input.ts']==old['sourceSha256']['src/core/agent_pointer_input.ts'] and mid['frozenSha256']['dist/core/agent_pointer_input.js']==old['compiledSha256']['dist/core/agent_pointer_input.js']
assert sha(root/'producer-pointer-before.cjs')==mid['frozenSha256']['src/scripts/verify_monotonic_human_quiet.cjs']
for i in range(1,4):
 r=read(root/f'final-{i}/results.json');assert r['passed'] and r['frozenInputsUnchanged'] and r['temporaryDataRemoved'] and len(r['cases'])==5
 assert r['actualElectronKeyboardCollector'] and r['readOnlyPrivateFunctionExport'] and r['localClockFixture'] and not r['actualOsClockChanged'] and not r['actualBrowserTask'] and not r['actualRustOrModels'] and not r['manualUser']
 assert r['fixtureHiddenRendererFlags']==['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
 for c in r['cases'][:3]:assert c['passed'] and not c['pendingAtBound'] and c['downHeld'] and c['releaseUnheld'] and c['settledIdleForMs']>=800 and c['elapsedAfterObservedReleaseMs']>=750
 assert r['cases'][1]['wallTimeFutureAfterRelease']
 assert r['cases'][3]['passed'] and r['cases'][3]['activitySequenceDelta']==1 and r['cases'][3]['elapsedSinceMarkerMs']>=1000
 assert r['cases'][4]['passed'] and r['cases'][4]['activitySequenceDelta']==0 and r['cases'][4]['elapsedSinceMarkerMs']<1000
for c in read(root/'native-cleanup.json'):assert c['producerExitCode']==0 and c['removed'] and c['onlyOwnRoot'] and not c['openHandlesAtRemoval'] and not Path(c['temporaryRoot']).exists()
chat=read(root/'main-chat/results.json');assert chat['passed'] and chat['closedAndCleaned'] and chat['physicalCommands']==['replaceText','clickId'] and chat['effectAssessments']==2 and not chat['fixtureErrors']
for p,h in read(root/'main-chat/frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
cleanup=read(root/'main-chat-cleanup.json');assert cleanup['producerExitCode']==0 and cleanup['onlyOwnRoot'] and cleanup['removed'] and not cleanup['openHandlesAtRemoval'] and not Path(cleanup['ownTemporaryRoot']).exists()
ts=(root/'typescript.log').read_text();assert re.search(r'Test Files\s+221 passed',ts) and re.search(r'Tests\s+4167 passed',ts)
assert re.search(r'Tests\s+376 passed',(root/'targeted-final.log').read_text())
assert not (root/'build-ts.log').read_text().strip() and 'error TS' not in (root/'typecheck.log').read_text()
assert '0 errors, 8 warnings' in (root/'lint.log').read_text() and '0 errors, 8 warnings' in (root/'lint-baseline-tabs.log').read_text()
for f in ['script-syntax.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'};assert 'valid' in (root/'openspec.log').read_text().lower()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in ['src/core/human_quiet.ts','src/tests/human_quiet.test.ts','src/scripts/verify_monotonic_human_quiet.cjs',str(base/'monotonic-human-quiet-contract.md')]:sources[p]=sha(p)
compiled_map={p:sha(p) for p in old['compiledSha256']};compiled_map['dist/core/human_quiet.js']=sha('dist/core/human_quiet.js')
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'7.1 partial: monotonic800ms human quiet metadata and local legacy fallback; epoch retained for records. Own pointer marker1s expiry becomes monotonic, preserving matching/ownership. Clock jumps no longer shorten/extend these windows.',
 'contract':str(base/'monotonic-human-quiet-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':compiled,'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4167,'files':221,'newCases':12,'fresh':True},'targeted':{'passed':376,'files':3,'fresh':True},'nativeCollectorAndPrivateWait':{'processes':3,'casesPerProcess':5,'readOnlyPrivateFunctionExport':True,'actualElectronInputCollector':True,'clockAndInputFixtures':True,'actualTaskRustModelOrManualUser':False,'allProducersExit0':True},
 'oldQuietClockFailuresReproduced':2,'oldPointerClockFailuresReproduced':2,'oldNormalClockPositive':True,'sameTaskResumptionUnitFixture':True,
 'nativeMainChatRegression':{'processes':1,'physicalCommands':2,'effectAssessments':2,'syntheticPlannerReviewerGuidanceConsent':True,'fixtureFlags':['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling'],'fullRenderedProductUi':False},
 'rust':{'passed':571,'ignored':9,'fresh':False,'identicalRustSourcesAndBinary':True},'buildTs':'passed','typecheck':'passed','lint':{'errors':0,'warnings':8,'warningsVerifiedInPriorTabsSnapshot':True},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'beforeSourcesAndCompiledMatchPredecessor':True,'beforeProducerVersionsPreserved':True,'initialInvalidCanvasSetupExcludedFromProductNegative':True,'midpointPointerNegativeUsesOldPointerAndCorrectedQuiet':True,'noRuntimeFunctionBodyOrReturnWasReplacedByNativeProbe':True,'allFinalOwnCachesRemovedAfterProducerExitAndNoOpenHandles':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['7.1/8.3/9.3 remain open for all-stage intervention, focus/OS/dialog/gesture/task/renderer/platform matrix. Native component probe calls a read-only export of compiled private wait and real collector; no real task/Rust/model/manual user in that producer.',
 'Clock fixture overrides Date.now only in test process, not OS clock. Pointer marker staged without CDP dispatch models a pending send; source event matching limits remain, including indistinguishable same-field input within the valid window.',
 'Main/chat regression uses actual Chromium/SDK/Rust but fixture judgments/consent and explicit hidden-renderer flags; unit resumption uses fake sidecar/model/executor. No real model quality/full UI/default settings or installed signed distribution proof.',
 'Only these activity/marker windows are made monotonic. Epoch is preserved, duration is transient and no new consent/permission/task budget authority is granted. Unknown legacy timing may add a conservative800ms window.',
 '30/55,18/32/13,124scenarios/63criteria and failed semantic review5.1/9.4 preserved. No model substitution/download, accounts/cloud/signing/publication/commit.'],
 'sourceSha256':sources,'compiledSha256':compiled_map,'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':validation['checks'],'productionRustUnchanged':True,'progress':validation['progress']},indent=2))
