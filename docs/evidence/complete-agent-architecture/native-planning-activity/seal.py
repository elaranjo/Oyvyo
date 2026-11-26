from pathlib import Path
import json,hashlib,datetime,re
r=Path(__file__).resolve().parent;repo=Path.cwd();b=Path('openspec/changes/complete-agent-architecture')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');prior=Path(f['previousValidation']);old=read(prior);assert sha(prior)==f['previousValidationSha256']
changed=list(f['sourceSha256'])
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
for p,h in old['sourceSha256'].items():assert sha(r/'before'/p if p in changed else p)==h,p
compiled=read(r/'compiled-current.json');delta=read(r/'compiled-delta.json')
assert len(compiled)==86 and set(delta['changed'])=={'target/release/oyvyo-agent','dist/core/browser_task_runtime.js','dist/core/rust_sidecar_client.js'}and delta['added']==['dist/core/planning_activity.js']and not delta['packageRenewed']
for p,h in compiled.items():assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(r/'before'/p if p in delta['changed']else p)==h,p
assert re.search(r'Tests\s+4427 passed',(r/'typescript-final.log').read_text())and re.search(r'Test Files\s+230 passed',(r/'typescript-final.log').read_text())
rust=(r/'rust-final.log').read_text();assert '468 passed; 0 failed; 9 ignored'in rust and '118 passed; 0 failed; 0 ignored'in rust
assert 'error TS'not in(r/'typecheck-final.log').read_text()and 'tsc --noEmit'in(r/'typecheck-final.log').read_text()
assert all(not row['messages']for row in read(r/'lint.json'))and not(r/'lint-stderr.log').read_text().strip()
assert not(r/'build-final.log').read_text().strip()and not(r/'diff-final.log').read_text().strip()
assert 'graceful shutdown passed'in(r/'protocol-final.log').read_text()
assert read(r/'audit-final.log')['classifications']==old['sourceClassifications']and read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}and 'is valid'in(r/'openspec-final.log').read_text()
assert len(re.findall(r'^- \[x\]',(b/'tasks.md').read_text(),re.M))==32
n=read(r/'native-results.json');assert n['passed']and n['frozenInputsUnchanged']and len(n['trials'])==3
for t in n['trials']:
 assert t['passed']and t['exitCode']==0 and t['temporaryRootRemoved']and not Path(t['root']).exists()
 assert all(t[k]for k in ['progressBeforeActorReply','progressDidNotAdvanceHostAcknowledgement','foreignRequestReturnedNoActivity','noCallbacksAfterRetirement','cacheCleared','proposalIsNotTaskCompletion'])
for p,h in read(r/'native-frozen-before.json')['frozenSha256'].items():assert sha(p)==h,p
c=read(r/'cua-stop-confirmed/results.json');assert all(c[k]for k in ['passed','cleanShutdown','frozenInputsUnchanged','sameTaskAutomaticResume','budgetNeverReset','durableRendererDelivery'])
assert not Path(c['temporaryRoot']).exists()
assert c['physicalEffects']==1 and c['after']['payload']['state']['budget']['action_used']==0
for p,h in c['frozenSha256'].items():assert sha(p)==h,p
assert read(r/'cua-stop-confirmed/cua-ui-receipt.json')['uiVerified']
failed=read(r/'cua-intervention/results.json');assert not failed['passed']and not failed.get('cleanShutdown')and 'sidecarPid'in failed['failure']
assert all(failed[k]for k in ['sameTaskAutomaticResume','budgetNeverReset','durableRendererDelivery'])
assert read(r/'static-fix-review.json')['compiledHelperIdenticalAfterRemovingComments']
# Verify each preserved native input against current bytes or an explicit historical copy.
history=[]
for frozen in r.rglob('*frozen*.json'):
 if frozen==r/'frozen-before.json':continue
 d=read(frozen);inputs=d.get('frozenSha256')or d.get('sha256')
 if not inputs:continue
 mappings={}
 for original,h in inputs.items():
  p=Path(original);rel=p.relative_to(repo)if p.is_absolute()else p
  candidates=[p]+list(r.glob('**/'+str(rel)))
  match=next((q for q in candidates if q.is_file()and sha(q)==h),None)
  assert match is not None,(str(frozen),original,h)
  mappings[original]=str(match)
 history.append({'frozen':str(frozen.relative_to(repo)),'verifiedMappings':mappings})
(r/'history-inputs.json').write_text(json.dumps(history,indent=2)+'\n')
new=['crates/oyvyo-agent-sidecar/src/planning_activity.rs','src/core/planning_activity.ts','src/tests/planning_activity.test.ts',str(b/'native-planning-activity-contract.md')]
sources=dict(old['sourceSha256']);sources.update({p:sha(p)for p in changed+new})
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'8.3/4.7/9.3 partial: real Rust inference display, request-bound read-only bounded observer, confirmed process shutdown','previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':old['sourceClassifications'],'acceptance':'not-attested','modelDecision':old['modelDecision'],'candidateSha256':sha('target/release/oyvyo-agent'),'compiledSha256':compiled,'sourceSha256':sources,'checks':{'typescript':{'passed':4427,'files':230,'fresh':True,'newCases':25},'rust':{'passed':586,'ignored':9,'fresh':True,'newCases':6},'typecheck':'passed','build':'passed','lint':{'scope':'five changed TS modules/tests','errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','protocol':'passed','nativeSdk':{'processes':3,'actualSdkRust':True,'modelInference':False,'passed':True,'exitCode':0,'temporaryProfilesRemoved':True},'nativeCua':{'actualMainBrowserRendererSqlite':True,'plannerAndAssessorsFixture':True,'modelInference':False,'sameTaskAutomaticResume':True,'budgetNeverReset':True,'durableRendererDelivery':True,'cleanShutdown':True,'trackedInputsUnchanged':True,'preCommentHelperMappedAndEquivalent':True}},'limitations':['32/55 tasks complete,23 open;18 implemented/32 partial/13 unproved;124 scenarios/63 source criteria;not-attested.','Native probes use held loopback fixture planners/assessors; no real model quality or new installed package proof. Qwen0.5B remains the only approved local reasoning model.','Historical-impact and terminal-reconciliation external phases and full 8.3/9.3 criteria remain open.','One canonical trial delivered correctly but failed immediate sidecar absence after Electron exit; preserved. SDK stop supervision weakness corrected independently; causal attribution of that original failure is not proved.','CUA passed before a comment-only helper change; compiled helper equivalence checked after removing comments. Final SDK/Rust probe uses current exact helper.','New native binary plus two changed JS artifacts and one added JS artifact;86 tracked subjects. Earlier package proofs historical,not renewed.','No Windows/Linux hosts or real multimodal evaluator available; signing,clean-OS,distribution and real-model general quality remain unproved. No alternative model,download,cloud,commit or publication.'],'evidenceSha256':{str(p.relative_to(repo)):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'tests':4427,'files':230,'rustPassed':586,'compiledSubjects':86,'progress':v['progress'],'acceptance':'not-attested'}))
