from pathlib import Path
import json,hashlib,datetime,re
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text())
f=read(r/'frozen-before.json');old=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];changed=list(f['sourceSha256'])
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
for p,h in old['sourceSha256'].items():assert sha(r/'before'/p if p in changed else p)==h,p
for p,h in f['compiledSha256'].items():assert sha(p)==h,p
assert len(f['compiledSha256'])==86 and f['compiledSha256']==old['compiledSha256']
e=read(r/'runner-equivalence.json');assert e['normalizedCodeIdentical']and sha(e['currentRunner'])==e['currentSha256']and sha(e['executedRunner'])==e['executedSha256']
reports=[];mappings=[]
for n in range(1,4):
 p=r/f'round-{n}/results.json';d=read(p)
 assert d['passed']and d['mainExit']=={'code':0,'signal':None}and not d.get('forcedCleanup')and not d['ownProcessesRemaining']and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()
 assert d['frozenInputsUnchanged']and d['originalWeightsUnchanged']and not d['syntheticModelOrTaskDecisions']and d['apfsNativePrivateClones']and not d['installedPackage']
 mapped={}
 for original,h in d['frozenSha256'].items():
  candidate=e['executedRunner']if original.endswith('/src/scripts/evaluate_local_budget_ui.cjs')else original
  assert sha(candidate)==h,(original,candidate);mapped[original]=candidate
 mappings.append({'round':n,'verifiedFrozenMappings':mapped})
 before=d['beforeGuidance'];after=d['after'];assert before['taskId']==after['taskId']and before['payload']['state']['objective']==after['payload']['state']['objective']and before['payload']['state']['objective_revision']==after['payload']['state']['objective_revision']
 assert after['payload']['state']['disposition']=='suspended'and after['payload']['state']['last_delivery']!='complete'
 budget=after['payload']['state']['budget'];assert budget['action_used']==budget['action_limit']==1 and budget['planning_used']>=before['payload']['state']['budget']['planning_used']
 assert d['probe']['localChats']>0 and d['probe']['requestCounts']['agent_next_action']>0 and d['probe']['requestCounts']['agent_start']==1
 assert not d['probe']['blockedPageNetworkRequests']and any(x['decision']=='retain_objective'for x in d['probe']['guidance'])and not any(x['type']=='waitingForHelp'for x in d['probe']['events'])
 assert all(not x['success']and x['suspended']and x['taskId']==after['taskId']for x in d['probe']['outcomes'])
 assert not d['page']['receiptIssued']and d['page']['stage']==0 and not d['pageEvents']
 assert d['ui']['inputEnabled']and not d['ui']['hasStop']and not d['ui']['falseGoal']and any(x['outcome']=='suspended'for x in d['ui']['outcomes'])and not any(x['outcome']=='completed'for x in d['ui']['outcomes'])and re.search('continu|retom',d['ui']['text'],re.I)
 reports.append(d)
assert len({d['temporaryRoot']for d in reports})==3 and len({d['after']['taskId']for d in reports})==3
for case in read(r/'visual-review.json')['rounds']:
 assert sha(case['capture'])==case['sha256']and all(case[k]for k in ['suspendedBadgeVisible','explicitContinuationTextVisible','inputVisible','stopAbsent','completedBadgeAbsent'])
failed=read(r/'startup-invalid-settings/round-1/results.json');assert not failed['passed']and 'ollama'in failed['error']and failed['mainExit']=={'code':0,'signal':None}and failed['temporaryRootRemoved']and not Path(failed['temporaryRoot']).exists()
assert 'ENOSPC'in(r/'preparation-failed/runner.log').read_text()and read(r/'environment.json')['preparationFailure']['removed']
assert all(not row['messages']for row in read(r/'lint.json'))and not(r/'lint-stderr.log').read_text().strip()and not(r/'syntax.log').read_text().strip()and not(r/'diff.log').read_text().strip()
assert re.search(r'Tests\s+8 passed',(r/'audit-tests.log').read_text())and read(r/'audit.log')['classifications']==old['sourceClassifications']and read(r/'audit.log')['sourceFiles']==901
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}and 'is valid'in(r/'openspec.log').read_text()
assert len(re.findall(r'^- \[x\]',(b/'tasks.md').read_text(),re.M))==32
executions=read(r/'execution-results.json');assert executions['matrixSha256']==sha(b/'acceptance-matrix.json')and len(executions['entries'])==2
for item in executions['entries']:
 assert item['scenarioId']in ['agent-loop-runtime:44','agent-loop-runtime:45']and item['configuration']=='local-real'and len(item['rounds'])==3 and item['runnerSha256']==e['executedSha256']and item['runnerCurrentSha256']==e['currentSha256']
 for row in item['rounds']:assert sha(row['report'])==row['sha256']
(r/'frozen-mappings.json').write_text(json.dumps(mappings,indent=2)+'\n')
new=['src/scripts/evaluate_local_budget_ui.cjs',str(b/'local-budget-ui-contract.md')];sources=dict(old['sourceSha256']);sources.update({p:sha(p)for p in changed+new})
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'8.3/9.3/9.4 partial: three independent real-Qwen main/chat/UI/SQLite rounds for configured global-budget suspension and retained-objective guidance','previousValidation':f['previousValidation'],'previousValidationSha256':sha(f['previousValidation']),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':old['sourceClassifications'],'acceptance':'not-attested','modelDecision':old['modelDecision'],'candidateSha256':old['candidateSha256'],'compiledSha256':old['compiledSha256'],'sourceSha256':sources,'checks':{'typescript':{'passed':4440,'files':230,'fresh':False,'productTypeScriptUnchanged':True},'rust':{'passed':586,'ignored':9,'fresh':False,'sourcesAndBinaryUnchanged':True},'auditTests':{'passed':8,'fresh':True},'newRunnerSyntax':'passed','newRunnerLint':{'errors':0,'warnings':0,'config':'ESLint recommended,node commonjs globals'},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'fresh':True,'mainProcesses':3,'realQwen':True,'localHostChatCalls':sum(d['probe']['localChats']for d in reports),'nativePlanningRequests':sum(d['probe']['requestCounts']['agent_next_action']for d in reports),'scenarioConfigurations':['agent-loop-runtime:44/local-real/budget1','agent-loop-runtime:45/local-real/budget1'],'normalExitAndCleanup':True,'noPhysicalPageEffects':True,'checkpointPreserved':True,'renderedSuspensionWithoutSuccess':True,'guidancePreservesObjectiveAndCounters':True,'originalWeightsUnchanged':True,'runnerNormalizedEquivalentAfterLintOnlyChanges':True}},'limitations':['32/55 tasks complete,23 open;18/32/13 source classifications;124 frozen scenarios/63 origins;not-attested. No complete 8.3/9.3/9.4 claim.','Budget1 is explicitly configured before production runtime call. Model/task/triage decisions are real. Proposal selection/discard consumes action count1;zero physical clicks,stage0,receipt remains unavailable. Not general task-delivery/model-quality acceptance.','UI presents explicit continuation and enabled input;this probe does not execute a later continuation or restart. Renderer screenshots do not composite native WebContentsView pixels;page state is separately read from Chromium/server events. No CUA/manual input.','Pre-boot copying failed ENOSPC and own directory was removed. Next boot rejected invalid settings and used ollama;that failed run has no real-model scenario proof. Both attempts preserved. APFS private clones and valid settings used for final rounds.','Three runs use executed runner preserved before lint-only comment/escape cleanup. Normalized esbuild/node24 code identical;frozen mappings identify actual bytes. No native rerun attributed to a new unexecuted hash.','Product compiled86subjects and Rustbinary unchanged;4440TS/586Rust/9ignored inherited. Eight audit tests,new runner lint/syntax and OpenSpec/audit checks fresh. No alternative model,download,cloud,signing,commit or publication;package remains historical. Windows/Linux and real multimodal evaluator unavailable.'],'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'realMainQwenRounds':3,'configuredScenarios':2,'auditTests':8,'compiledProductUnchanged':True,'progress':v['progress'],'acceptance':'not-attested'}))
