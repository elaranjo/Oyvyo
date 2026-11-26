from pathlib import Path
import json,hashlib,re,datetime,subprocess
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());a=read(c/'baseline-audit.json');old=read(r/'before'/c/'baseline-audit.json');assert a['counts']==old['counts']=={'implemented':20,'partial':30,'unproved':13};assert [i['assessment']for i in a['items']]==[i['assessment']for i in old['items']];assert len(a['sourceSnapshot'])==934 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M);tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text());assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4549 passed (4549)'in(r/'typescript-full.log').read_text()and '233 passed (233)'in(r/'typescript-full.log').read_text();assert '10 passed (10)'in(r/'tests.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log']:assert not(r/p).read_text().strip()
assert 'is valid'in(r/'openspec-strict.log').read_text();assert read(r/'audit.log')['sourceFiles']==934;assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'};assert len(f['compiledSha256'])==88 and all(sha(p)==h for p,h in f['compiledSha256'].items())
d=read(r/'run/results.json');summary=read(r/'summary.json');receipt=read(r/'process.json');assert receipt['exitCode']==0 and d['passed']and d['normalNativeExit']and d['profileRemovedAfterExit']and not d['remainingOwnedPids'];assert summary['elapsedSoakMs']>=1200000 and summary['cycles']==12;assert d['configuration']==read(r/'configuration.json');assert all(sha(p)==h for p,h in d['frozenSha256'].items());assert d['frozenInputsUnchanged'];assert summary['retention']['status']=='no-growth-above-declared-tolerance';assert summary['sampler']['samples']>=1100 and summary['sampler']['gapsOverFiveSeconds']==0;assert read(r/'sleep-guard-exit.json')['exitCode']==0;assert read(r/'sleep-guard.json')['waitsForHostPid']==d['hostPid'];assert sha(r/'configuration.json')==read(r/'running-process.json')['configSha256'];assert read(r/'artifacts-after.json')['originalModelsMetadataRuntimesUnchanged']
for i,row in enumerate(d['cycles']):
 assert row['cycle']==i+1 and row['actualQwenAndShowui']and row['releasedWorkers']and row['emptyQueues']and row['layaReady']and len(row['workerPids'])==2 and len(row['postRelease'])==3;assert(row.get('processingBeforeCancel')if i%2 else row.get('actualWarmVision'))
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'4.7/10.8 partial:20minute same-host SDK/native Qwen0.5B/ShowUI/Laya repeated load/cancel/unload with coarse post-release retention observation',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':f['compiledSha256']['target/release/oyvyo-agent'],'compiledSha256':f['compiledSha256'],
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4549,'files':233,'fresh':True,'newTests':10},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'sameHostAndSidecar':True,'durationMs':summary['elapsedSoakMs'],'cycles':12,'QwenKnownJsonSuccessfulCalls':12,'ShowuiSuccessfulCalls':18,'ShowuiProcessingThenCancelledCalls':6,'postReleaseSamples':36,'normalNativeExit':True,'profileRemovedAfterNativeDescendantExit':True,'sleepGuardExited':True,'modelRuntimeAnd88CompiledSubjectsUnchanged':True}},
 'summary':summary,
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task/original criterion promotion.',
 'One20minute Node/SDK/EmbeddedModels/sidecar host on macOS arm64,12mixed active/idle cycles,public identical PNG/query and bounded Qwen JSON. No app main/UI/browser,semantic quality,pixel verification or other workloads/targets.',
 'Coarse exploratory detector fixed before execution:median cycles2-4vs10-12,RSS margin max128MiB/20%,heap/external max32MiB/20%. No growth above tolerance is not universal leak absence;smaller/transformed/native/GPU leaks are not ruled out.',
 'RSS sums shared resident pages;no exclusive/compressed/swap measurements. No forcedGC;producer retains its own sample records and that observer overhead remains included. No short-protocol200ms performance budget applied to this1s soak.',
 'Observed sampler gaps retained,no gap over5s. Idle-sleep inhibition started after the host began and ended with it;no guarantee against manual sleep or all external interference inferred.',
 'Worker PID absence,empty controllers/queues/leases/SDK requests and Laya restricted golden are component lifecycle observations,not global session/platform/privacy or release acceptance.',
 'No product source/compiled/native changes,download/model replacement,cloud operation,stage/commit/push/signing/installation/publication. Required full coverage remains open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'};(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');assert all(sha(p)==h for p,h in v['sourceSha256'].items());print(json.dumps({'sealed':True,'freshTs':4549,'sourceFiles':934,'cycles':12,'durationMs':summary['elapsedSoakMs'],'progress':v['progress']}))
