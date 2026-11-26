from pathlib import Path
import json,hashlib,datetime,re,subprocess,collections
r=Path(__file__).resolve().parent;repo=Path.cwd();c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());write=lambda p,d:Path(p).write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
f=read(r/'frozen-before.json');previous=Path(f['previousValidation']);assert sha(previous)==f['previousValidationSha256'];prev=read(previous)
assert all(sha(p)==h for p,h in prev['evidenceSha256'].items()),'Previous sealed evidence changed'
a=read(c/'baseline-audit.json');assert a['counts']=={'implemented':20,'partial':30,'unproved':13};assert all(sha(p)==h for p,h in a['sourceSnapshot'].items())
oldTasks=(r/'before'/c/'tasks.md').read_text();tasks=(c/'tasks.md').read_text();taskRows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M)
old=taskRows(oldTasks);new=taskRows(tasks);assert len(old)==len(new)==55;assert [(n,t)for _,n,t in old]==[(n,t)for _,n,t in new];assert [(n,before,after)for (before,n,_),(after,_,_)in zip(old,new)if before!=after]==[('8.3',' ','x')];assert sum(s=='x'for s,_,_ in new)==33
priorAudit=read(r/'before'/c/'baseline-audit.json');promotions=[i['source']for i,j in zip(a['items'],priorAudit['items'])if i['assessment']!=j['assessment']];assert set(promotions)=={'unify-agent-verification-and-recovery:8.3','agent-proactive-task-completion:5.4'}
assert '4471 passed (4471)'in(r/'typescript-full-final.log').read_text();assert '230 passed (230)'in(r/'typescript-full-final.log').read_text();assert '473 passed (473)'in(r/'targeted-final.log').read_text()
for p in ['lint-final.log','producer-lint-final.log','audit-test-lint.log','diff-check-final.log','build-cancel-final.log']:assert not(r/p).read_text().strip(),p
assert 'error TS' not in (r/'typecheck-final-fixed.log').read_text()
assert 'is valid'in(r/'openspec-strict.log').read_text();assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'};assert read(r/'audit-final.log')['sourceFiles']==907
current=read(r/'candidate-expanded.json')['compiledSha256'];inherited=read(r/'candidate-input.json')['compiledSha256'];assert len(current)==87 and len(inherited)==86;assert all(current[p]==h for p,h in inherited.items());assert all(sha(p)==h for p,h in current.items());assert current['target/release/oyvyo-agent']==prev['candidateSha256']
write(r/'compiled-current.json',current)
delta={p:{'before':prev['compiledSha256'].get(p,sha(r/'before'/p)if(r/'before'/p).exists()else None),'after':h,'inheritedManifestSubject':p in inherited}for p,h in current.items()if prev['compiledSha256'].get(p)!=h};assert len(delta)==7;write(r/'compiled-delta.json',delta)
labels=['ui-en','ui-pt-BR','help-checkpoint']+[f'{m}-{n}'for m in ['budget','cancel']for n in range(1,4)]+['cancel-expanded-manifest'];reports={label:read(r/label/'results.json')for label in labels}
for label,d in reports.items():
 assert d['passed']and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists(),label
 assert not d.get('forcedCleanup'),label
 assert d.get('mainExit',d.get('exit'))=={'code':0,'signal':None},label
 assert d['frozenInputsUnchanged'],label
 assert all(sha(p)==h for p,h in d['frozenSha256'].items()),label
 if label.startswith(('budget','cancel')):assert d['originalWeightsUnchanged']and d['realQwen']and d['probe']['localChats']>0
 if label.startswith('ui-'):assert len(d['cases'])==27 and d['fixtureProgressMessagesPermissions']and not d['actualTaskOrModel']
assert reports['help-checkpoint']['before']==reports['help-checkpoint']['duringWait'];assert reports['help-checkpoint']['ui']['panelWidth']>=300
expanded=reports['cancel-expanded-manifest'];assert all(expanded['frozenSha256'][p]==h for p,h in current.items()),'Expanded subject manifest must be bound before native run'
# Exact historical mapping preserves each old digest; never renew old observations.
index={}
for p in r.rglob('*'):
 if p.is_file()and p.suffix in ['.js','.cjs','.json','.ts','.tsx']:index.setdefault(sha(p),[]).append(str(p))
mappings=[];missing=[];roots=[]
for report in sorted(r.rglob('results.json')):
 d=read(report)
 if d.get('temporaryRoot'):roots.append(d['temporaryRoot'])
 for p,h in d.get('frozenSha256',{}).items():
  source=Path(p);chosen=str(source)if source.exists()and sha(source)==h else next(iter(index.get(h,[])),None)
  entry={'report':str(report.relative_to(repo)),'originalPath':p,'sha256':h,'verifiedAt':chosen};(mappings if chosen else missing).append(entry)
assert not missing,missing;write(r/'historical-proof-mappings.json',{'mappings':mappings,'missing':missing})
processes=subprocess.check_output(['ps','-axo','pid=,ppid=,command='],text=True).splitlines();survivors=[line for line in processes if any(root in line for root in roots)];remaining=[root for root in roots if Path(root).exists()];assert not survivors and not remaining,(survivors,remaining)
write(r/'cleanup-review.json',{'allRecordedTemporaryRootsAbsent':True,'recordedRoots':len(set(roots)),'matchingProcesses':survivors,'currentProcessesNormalExit':len(reports),'forcedCleanupInCurrentProofs':False})
sourceHashes={**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')}
for p in f['sourceSha256']:sourceHashes[p]=sha(p)
validation={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,'scope':'8.3 completed: typed UI phases/outcomes/precedence/locales, honest explicit cancellation, actual help checkpoint and real local budget/cancel integration','previousValidation':str(previous),'previousValidationSha256':sha(previous),'previousEvidenceImmutable':True,'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':['8.3'],'originalCriteriaPromoted':promotions,'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':prev['modelDecision'],'candidateSha256':current['target/release/oyvyo-agent'],'compiledSha256':current,'sourceSha256':sourceHashes,'checks':{'typescript':{'passed':4471,'files':230,'fresh':True,'newCases':19,'targetedPassed':473},'rust':{'passed':586,'ignored':9,'fresh':False,'sourcesAndBinaryUnchanged':True},'typecheck':'passed','build':'passed','lint':{'typescriptFiles':10,'cjsProducers':3,'errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'uiLocales':2,'checksPerLocale':27,'realQwenBudgetRounds':3,'realQwenCancellationRounds':3,'additionalCancellationExpandedManifest':1,'helpCheckpointFixture':True,'helpCheckpointStable':True,'normalCurrentProcessExits':10,'profilesRemoved':True,'sourceWeightsUnchanged':True}},'limitations':['33/55 complete,22open;20implemented/30partial/13unproved;124frozen scenarios/63criteria;not-attested. No release or all-model-quality acceptance.','Two locale UI matrices use fixture progress/messages/permissions. Help checkpoint uses loopback planner and independent assistance reviewer fixtures. Real Qwen0.5B/Laya integration is limited to configured budget1/guidance and pre-dispatch cancellation,with zero physical actions/delivery.','Three primary rounds per real mode bind the inherited86-subject map. Added agent_failure.js as87th sealed subject and ran one additional unchanged-candidate cancellation with all87 subjects frozen before/after. Seven compiled subjects differ from predecessor including this helper;nativebinary unchanged.','Rust586/9 inherited with Rust sources/binary unchanged;freshTS4471. Packaged-macOS proof remains historical. Windows/Linux hosts,multimodal real evaluator,signing,clean install/upgrade and remaining criteria stay open.','Preserved intermediate failures/insufficient oracles,wrong cancellation body and unreadable early-help capture. Final help producer now requires stable readable geometry. See review-findings.json and exact historical digest mappings.','No commit/stage/push or alternative model download. Existing unrelated worktree preserved.']}
validation['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p.name!='validation.json'};write(r/'validation.json',validation)
assert all(sha(p)==h for p,h in validation['sourceSha256'].items());assert all(sha(p)==h for p,h in validation['compiledSha256'].items());assert all(sha(p)==h for p,h in validation['evidenceSha256'].items());print(json.dumps({'sealed':True,'progress':validation['progress'],'freshTs':4471,'compiledSubjects':87,'nativeProcesses':10,'mappedFrozenInputs':len(mappings),'evidenceFiles':len(validation['evidenceSha256'])}))
