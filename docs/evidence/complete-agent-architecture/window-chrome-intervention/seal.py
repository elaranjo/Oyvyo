from pathlib import Path
import json, hashlib, re, datetime

root = Path('docs/evidence/complete-agent-architecture/window-chrome-intervention')
base = Path('openspec/changes/complete-agent-architecture')
prior = Path('docs/evidence/complete-agent-architecture/monotonic-human-quiet/validation.json')
read = lambda p: json.loads(Path(p).read_text())
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
old = read(prior)
changed = sorted(p for p,h in old['sourceSha256'].items() if sha(p) != h)
expected = ['src/main/tabs.ts', 'src/tests/chat_abort_and_ui_feedback.test.ts'] + [str(base/p) for p in ['baseline-audit.json', 'implementation-evidence.md', 'traceability.md', 'runtime-contract-inventory.md']]
assert changed == sorted(expected), changed
compiled = sorted(p for p,h in old['compiledSha256'].items() if sha(p) != h)
assert compiled == ['dist/main/tabs.js'], compiled
for p,h in old['evidenceSha256'].items(): assert sha(p) == h, p
for snapshot,source in [('tabs-before.ts','src/main/tabs.ts'), ('chat-tests-before.ts','src/tests/chat_abort_and_ui_feedback.test.ts'), ('previous-baseline-audit.json',str(base/'baseline-audit.json'))]:
    assert sha(root/snapshot) == old['sourceSha256'][source], snapshot
assert sha(root/'tabs-before.js') == old['compiledSha256']['dist/main/tabs.js']
before = read(root/'before/results.json')
assert not before['passed'] and before['frozenInputsUnchanged'] and len(before['cases']) == 8
assert before['frozenSha256']['src/main/tabs.ts'] == old['sourceSha256']['src/main/tabs.ts']
assert before['frozenSha256']['dist/main/tabs.js'] == old['compiledSha256']['dist/main/tabs.js']
assert sha(root/'producer-initial.cjs') == before['frozenSha256']['src/scripts/verify_window_chrome_intervention.cjs']
assert [c['passed'] for c in before['cases']] == [False, True, False, False, False, False, False, True]
initial = read(root/'initial-shutdown-error/results.json')
assert initial['passed'] and len(initial['cases']) == 8
assert sha(root/'tabs-initial.ts') == initial['frozenSha256']['src/main/tabs.ts']
assert sha(root/'producer-initial.cjs') == initial['frozenSha256']['src/scripts/verify_window_chrome_intervention.cjs']
assert 'NSAlert runModal' in (root/'final-1-shutdown-sample.txt').read_text()
for i in range(1,4):
    r = read(root/f'final-{i}/results.json')
    assert r['passed'] and r['frozenInputsUnchanged'] and r['temporaryDataRemoved'] and len(r['cases']) == 8 and all(c['passed'] for c in r['cases'])
    assert r['actualElectronCollector'] and r['actualAgentFence'] and r['inputAndFocusFixtures']
    assert not r['actualBrowserTaskOrModels'] and not r['manualOsUser'] and 'uncaughtException' not in r
    assert r['fixtureHiddenRendererFlags'] == ['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']
    for p,h in r['frozenSha256'].items(): assert sha(p) == h, p
    assert r['cases'][0]['sequenceDelta'] == 1 and not r['cases'][0]['fenceCurrent']
    assert r['cases'][2]['ownerKeyboardListeners'] == 1
    assert r['cases'][3]['idleForMs'] < 100 and r['cases'][7]['sequenceDelta'] == 0
cleanup = read(root/'native-cleanup.json')
assert len(cleanup) == 4
for row in cleanup:
    assert row['producerExitCode'] == (1 if row['round'] == 'before' else 0)
    assert row['removed'] and row['onlyOwnRoot'] and not row['openHandlesAtRemoval'] and not Path(row['temporaryRoot']).exists()
for row in read(root/'additional-cleanup.json'):
    assert row['removed'] and row['terminalVerifiedByTool'] and row['onlyOwnRoot'] and not row['openHandlesAtRemoval'] and not Path(row['temporaryRoot']).exists()
chat = read(root/'main-chat/results.json')
assert chat['passed'] and chat['closedAndCleaned'] and chat['physicalCommands'] == ['replaceText','clickId'] and chat['effectAssessments'] == 2 and not chat['fixtureErrors']
for p,h in read(root/'main-chat/frozen-before-run.json')['frozenSha256'].items(): assert sha(p) == h, p
ts = (root/'typescript.log').read_text()
assert re.search(r'Test Files\s+222 passed', ts) and re.search(r'Tests\s+4175 passed', ts)
assert re.search(r'Tests\s+6 failed \| 4169 passed', (root/'typescript-before-fixture-fix.log').read_text())
assert re.search(r'Tests\s+43 passed', (root/'input-targeted.log').read_text())
assert re.search(r'Tests\s+401 passed', (root/'targeted.log').read_text())
assert not (root/'build-ts.log').read_text().strip() and not (root/'typecheck.log').read_text().strip()
assert '0 errors, 8 warnings' in (root/'lint.log').read_text()
for name in ['script-syntax.log','diff.log']: assert not (root/name).read_text().strip()
assert 'not-attested' in (root/'audit.log').read_text()
assert read(root/'matrix.log') == {'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower()
audit = read(base/'baseline-audit.json')
assert audit['counts'] == {'implemented':18,'partial':32,'unproved':13}
assert sha('target/release/oyvyo-agent') == old['candidateSha256']
sources = {p:sha(p) for p in old['sourceSha256']}
new = ['src/main/window_input_activity.ts','src/tests/window_input_activity.test.ts','src/scripts/verify_window_chrome_intervention.cjs',str(base/'window-chrome-intervention-contract.md')]
for p in new: sources[p] = sha(p)
compiled_map = {p:sha(p) for p in old['compiledSha256']}
compiled_map['dist/main/window_input_activity.js'] = sha('dist/main/window_input_activity.js')
validation = {
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'7.1 partial: native owner chrome input invalidates matching window/profile/partition tasks; bounded holds survive page/chrome focus transfer and release in either surface, with monotonic quiet and scoped renderer retirement.',
 'contract':str(base/'window-chrome-intervention-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'changedPriorSources':changed,'changedPriorCompiled':compiled,'candidateSha256':sha('target/release/oyvyo-agent'),'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4175,'files':222,'newCases':8,'fresh':True},'targeted':{'inputCases':43,'inputFiles':2,'earlierRegressionCases':401,'earlierRegressionFiles':5},
  'nativeOwnerAndPageInput':{'processes':3,'casesPerProcess':8,'allProducerExit0':True,'actualElectronAndFence':True,'inputFocusHiddenRendererFixtures':True,'actualTaskModelsOrManualOsUser':False},
  'negativeBaseline':{'failingChecks':6,'positiveControls':2,'matchesPredecessorSourceAndCompiled':True},
  'nativeMainChatRegression':{'processes':1,'physicalCommands':2,'effectAssessments':2,'exitCode':0,'syntheticPlannerReviewerGuidanceConsent':True,'fixtureHiddenRendererFlags':True,'fullRenderedProductUi':False},
  'rust':{'passed':571,'ignored':9,'fresh':False,'identicalRustSourcesAndBinary':True},'buildTs':'passed','typecheck':'passed','lint':{'errors':0,'warnings':8,'inheritedTabsDirectiveWarnings':True},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'priorEvidenceBytesUnchanged':True,'firstPassingComponentReportNotAcceptedAsTerminalLifecycleProof':True,'firstShutdownExceptionPreservedAndFixed':True,'firstFullSuiteFailurePreservedAndFixtureCorrected':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['7.1/8.3/9.3 remain open. Native component input/focus fixtures do not attest full task resumption, manual OS focus/dialog/gesture matrix, default visible product UI, installed runtime or other platforms.',
  'One real main/chat/Chromium/SDK/Rust regression uses fixture judgments/consent and hidden-renderer flags; it does not prove real model quality or semantic acceptance9.4.',
  'Window blur retires holds whose release may occur elsewhere; this does not implement a new global-focus/background policy or grant consent. Ambiguous overflow remains paused until window reset.',
  '30/55 tasks,18/32/13 origins,124scenarios/63criteria preserved. Qwen0.5B only; no alternative weights, accounts/cloud/signing/publication/commit. Rust tests inherited for identical sources/binary, not rerun.'],
 'sourceSha256':sources,'compiledSha256':compiled_map,
 'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'},
}
(root/'validation.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'sealed':True,'checks':validation['checks'],'progress':validation['progress']},indent=2))
