from pathlib import Path
import json,hashlib,re,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'local-context-answer-oracle/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
changed=['src/core/browser_task_runtime.ts','src/core/agent_assessment_scope.ts','src/security/agent_diagnostics.ts','src/tests/agent_assessment_scope.test.ts','src/tests/agent_diagnostics.test.ts','src/tests/browser_task_runtime.test.ts']+[str(b/f)for f in ['tasks.md','implementation-evidence.md','traceability.md','baseline-audit.json']]
for p in changed:
 if p in old['sourceSha256']:assert sha(r/'before'/p)==old['sourceSha256'][p],p
for p,h in old['sourceSha256'].items():
 if p not in changed:assert sha(p)==h,p
compiled=read(r/'compiled-current.json');delta=read(r/'compiled-delta.json');expected=['dist/core/browser_task_runtime.js','dist/security/agent_diagnostics.js','dist/core/agent_assessment_scope.js']
assert delta['changedPreviousArtifacts']==expected and delta['added']==['dist/security/assessment_invalidation.js']and delta['nativeBinaryUnchanged']and delta['notARebuiltOrRetestedPackage']
for p,h in compiled.items():assert sha(p)==h,p
for p,h in old['compiledSha256'].items():
 if p in expected:assert sha(r/'before'/p)==h,p
 else:assert sha(p)==h,p
assert len(compiled)==81 and sha('target/release/oyvyo-agent')==old['candidateSha256']
native=read(r/'native-results.json');assert native['passed']and native['frozenInputsUnchanged']and len(native['trials'])==3
for p,h in native['frozenSha256'].items():assert sha(p)==h,p
for trial in native['trials']:
 assert trial['passed']and trial['exitCode']==0 and trial['temporaryRootRemoved']and not Path(trial['temporaryRoot']).exists()and len(trial['cases'])==4
 assert trial['cases'][0]['zeroProviderCalls']
 during=trial['cases'][1];assert during['actualSdkSettledBeforeOwner']and during['providerStreamClosed']and during['diagnostic']['reason']=='assessment_activity_changed'and during['diagnostic']['trigger']=='assessment_during_request'
 assert trial['cases'][2]['stage']=='assessment_before_dispatch'and trial['cases'][2]['reason']=='assessment_objective_changed'
 assert trial['cases'][3]['stage']=='assessment_after_response'and trial['cases'][3]['reason']=='assessment_generation_changed'
 assert all(c['providerCalls']==1 and not c['staleOutputPublished']for c in trial['cases'][2:])
# Preserve, do not relabel, the first native proof before naming the generic
# protected-dispatch guard precisely (it also guards the first SDK call).
history=read(r/'native-stage-history.json');intermediate=read(r/'before-stage-native-results.json');assert intermediate['passed']
for p,h in intermediate['frozenSha256'].items():assert sha(history['preservedMappings'].get(p,p))==h,p
pending=read(r/'native-input-pending.json');assert pending['manualUnlockRequired']and pending['nativeInputTrialsExecuted']==0 and pending['userReplyPending']
assert 'Mac is locked'in pending['observation']
# Exact model prompt/schema bodies remain those of the predecessor.
before=(r/'before/src/core/browser_task_runtime.ts').read_text();current=Path('src/core/browser_task_runtime.ts').read_text()
def prompt(s):
 start=s.index('      const prompt = [',s.index('const assessCompletionCurrent ='));end=s.index('].join("\\n\\n");',start);return s[start:end]
assert prompt(before)==prompt(current)
log=(r/'typescript-final.log').read_text();assert re.search(r'Test Files\s+227 passed',log)and re.search(r'Tests\s+4364 passed',log)
assert '386 passed'in(r/'targeted-final.log').read_text()and '16 passed'in(r/'scope-final.log').read_text()
assert '1 failed'in(r/'targeted.log').read_text()and 'Relative import paths need explicit file extensions'in(r/'typecheck.log').read_text()
for f in ['lint-final.log','build-final.log','diff.log']:assert not(r/f).read_text().strip(),f
assert 'tsc --noEmit'in(r/'typecheck-final.log').read_text()and 'error TS'not in(r/'typecheck-final.log').read_text()
assert 'is valid'in(r/'openspec.log').read_text()and 'not-attested'in(r/'audit-final.log').read_text()
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
a=read(b/'baseline-audit.json');assert a['counts']=={'implemented':18,'partial':32,'unproved':13}
t=(b/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',t,re.M))==32 and all(re.search(r'^- \[ \] '+re.escape(task)+' ',t,re.M)for task in ['7.1','8.3','9.3'])
new=['src/security/assessment_invalidation.ts',str(b/'assessment-invalidation-reasons-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
'scope':'7.1/8.3/9.3 partial: first closed invalidation reason and guard stage, one completion diagnostic per stale assessment, actual SDK/native cancellation settlement preserved. Original Mac CUA/pre-planner causes remain unresolved.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
'checks':{'typescript':{'passed':4364,'files':227,'targetedRuntimeAndSecurityCases':386,'newCases':6,'fresh':True},'rust':{'passed':580,'ignored':9,'fresh':False,'sourcesAndBinaryUnchanged':True},'typecheck':'passed','build':'passed','lint':{'scope':'four runtime/security modules and three test files','errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed',
'unitRuntime':{'viewportReobservesSameTask':True,'onlyFreshCompletionAccepted':True,'noActionOrHelpOrNewTask':True,'threeStaleAssessmentSuspensionUnchanged':True,'oneDiagnosticPerActualStaleAssessment':True,'privateAndUnknownMetadataNotExportedAsReason':True},
'nativeComponent':{'processes':3,'cases':12,'actualSdkRust':True,'httpProviderFixture':True,'noPreAdmissionRpc':True,'waitsActualCancellationSettlementAndStreamClosure':True,'noStaleFallbackOrOutput':True,'exit0AndOwnProfilesRemoved':True,'actualModelOrBrowserOrOsInput':False},
'nativeInput':{'pendingManualUnlock':True,'cuaObservedMacLockedThisTurn':True,'trialsExecuted':0,'noInferredUnlockFromElapsedTime':True},
'compiled':{'previousChanged':3,'added':1,'totalTrackedArtifacts':81,'nativeBinaryUnchanged':True,'newPackageOrQualityProof':False}},
'candidateSha256':old['candidateSha256'],'compiledSha256':compiled,'sourceSha256':{p:sha(p)for p in list(dict.fromkeys(list(old['sourceSha256'])+changed+new))},
'limitations':['32/55complete,23open;18/32/13,124scenarios/63criteria;not-attested.No task promoted.7.1/8.3/9.3 retain full criteria.',
'Controlled reasons identify the first detected invalid guard or a detected page-difference category,not its exclusive/root cause or human provenance. No diagnosis of the old pre-planner suspension/width animation or old Mac-lock CUA counterexample is asserted.',
'Current CUA native-app entry returned Mac locked and manual unlock was requested. No physical OS input or Mac lock/unlock cycle was exercised. Browser inventory is not retained. Unit viewport/profile cases are synthetic;native component uses real SDK/Rust with HTTP provider fixtures,no task/main/browser/model quality proof.',
'Cancellation still awaits actual underlying SDK settlement. Live-valid callback behavior,signatures,limits/counters,prompts/schemas/models/permissions remain as before;untyped invalid truthy callback data now fails closed. Reason/phase metadata grants no task authority or fallback.',
'First test caught duplicate diagnostic emission and an import-path typecheck error;both preserved and corrected. Intermediate native proof before renaming the general protected-request guard to before_dispatch is retained with exact old-source mappings,not rehashed into current proof.',
'Three old JS modules changed andone shared-code module added. Native binary unchanged;80-artifact prior package/quality evidence is historical and not promoted to the new81-artifact build. Current package/main/UI/quality/resource/signature/installation andWindows/Linux/multimodal gates remain pending. Rust580/9 inherited,not rerun.',
'No new model/download,external account/cloud,publication,commit,OS-unlock bypass or physical terminal-window close enablement.'],
'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
