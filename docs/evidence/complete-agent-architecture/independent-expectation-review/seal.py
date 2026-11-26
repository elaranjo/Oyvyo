from pathlib import Path
import json,hashlib,subprocess,datetime,re
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());write=lambda p,v:Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for chunk in iter(lambda:s.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());compiled=prev['compiledSha256'];assert len(compiled)==88 and all(sha(p)==h for p,h in compiled.items());assert read(r/'restoration.json')['sourceAndCompiledBaselineRestoredExactly']
a=read(c/'baseline-audit.json');before=read(r/'before'/c/'baseline-audit.json');assert a['counts']==before['counts']=={'implemented':20,'partial':30,'unproved':13};assert [i['assessment']for i in a['items']]==[i['assessment']for i in before['items']];assert all(sha(p)==h for p,h in a['sourceSnapshot'].items());assert len(a['sourceSnapshot'])==918
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M);tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text());assert len(tasks)==55 and sum(i[0]=='x'for i in tasks)==33
assert not Path('crates/oyvyo-agent-sidecar/src/expectation_review.rs').exists();assert not Path('src/scripts/verify_expectation_review.cjs').exists()
for p in ['crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/model_capabilities.rs']:assert sha(p)==f['sourceSha256'][p]
restored=(r/'rust-restored.log').read_text();assert '478 passed; 0 failed; 9 ignored'in restored and '118 passed; 0 failed; 0 ignored'in restored
for p in ['rust-full-final.log','rust-schema-final.log','rust-binary-final.log']:assert '483 passed; 0 failed; 10 ignored'in(r/p).read_text()
assert '8 passed (8)'in(r/'audit-tests.log').read_text();assert not(r/'diff.log').read_text().strip();assert 'is valid'in(r/'openspec-strict.log').read_text();assert read(r/'audit.log')['sourceFiles']==918;assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
summary=read(r/'semantic-summary.json');assert len(summary)==3 and all(i['executedByFrozenLoop']==18 and i['totalDivergencesFromTerminalAssertion']==9 for i in summary);assert summary[-1]['completeRecords']==18 and summary[-1]['falsePositivesInCompleteRecords']==9
for parent in [r/'before-semantic-schema-simplification',r/'before-binary-adequacy-contract',r]:
 log=(parent/'semantic-development-1.log').read_text();assert 'left: 9'in log and 'right: 0'in log and '1 failed'in log
 process=read(parent/'semantic-processes.json')[0];assert process['exitCode']==101 and not process['passed']and not process['remainingOwnedPids']and process['rootRemovedAfterTerminalExit']
for parent,name in [(r/'before-semantic-schema-simplification','executed-test-binaries.json'),(r/'before-binary-adequacy-contract','executed-test-binary.json'),(r/'rejected-binary-candidate','executed-test-binary.json')]:
 pins=read(parent/name);pins={pins['path']:pins['sha256']}if 'path'in pins else pins
 assert all(sha(parent/p)==h for p,h in pins.items())
receipts=read(r/'processes.json');assert len(receipts)==3 and all(i['passed']and i['exitCode']==0 and not i['remainingOwnedPids']and i['rootRemovedAfterTerminalExit']for i in receipts)
for n in range(1,4):
 d=read(r/f'expectation-{n}/results.json');assert d['passed']and d['frozenInputsUnchanged']and d['temporaryRootRemoved'];assert d['nativeExitCode']==0 and len(d['cases'])==6 and not d['actionsExecuted'];assert not Path(d['temporaryRoot']).exists()
assert read(r/'artifacts-after.json')['allOriginalModelsAndRuntimesUnchanged']
# Resolve subjects from rejected candidates to their preserved bytes. None are
# treated as the current qualified product, whose 88 hashes match predecessor.
index={}
for p in r.rglob('*'):
 if p.is_file():index.setdefault(sha(p),[]).append(str(p))
mappings=[];roots=[]
for p in r.rglob('results.json'):
 d=read(p)
 if d.get('temporaryRoot'):roots.append(d['temporaryRoot']);assert not Path(d['temporaryRoot']).exists()
 for original,h in d.get('frozenSha256',{}).items():
  file=Path(original);chosen=str(file)if file.exists()and sha(file)==h else next(iter(index.get(h,[])),None);assert chosen,(original,h);mappings.append({'report':str(p),'originalPath':original,'sha256':h,'verifiedAt':chosen})
for p in r.rglob('*running-process.json'):
 d=read(p)
 if d.get('temporaryRoot'):roots.append(d['temporaryRoot']);assert not Path(d['temporaryRoot']).exists()
assert not any(root in line for root in roots for line in subprocess.check_output(['ps','-axo','command='],text=True).splitlines())
write(r/'historical-proof-mappings.json',{'mappings':mappings,'missing':[]});write(r/'cleanup-review.json',{'recordedTemporaryRootsAbsent':len(set(roots)),'rejectedSemanticProcesses':3,'experimentalFixtureNativeProcesses':3,'remainingRecordedOwnedPids':[],'qualifiedProductRestoredExactly':True})
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,'scope':'5.1 experimental semantic review rejected; qualified product restored; typed expectation contract draft awaiting user decision','previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested','candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'checks':{'restoredRust':{'passed':596,'ignored':9,'fresh':True},'experimentalRust':{'passed':601,'ignored':10,'newContractTests':5,'productEnabled':False},'experimentalSemantic':{'variants':3,'actualQwen05Calls':54,'callsPerVariant':18,'divergencesPerVariant':9,'qualified':False,'notAcceptanceHoldout':True},'experimentalNative':{'sdkActorProcesses':3,'casesPerProcess':6,'judgmentFixtures':True,'browserActions':0,'qualifiedSemanticProof':False},'typescript':{'previousFullPassed':4494,'files':230,'freshFull':False,'productTsAndCompiledJsUnchanged':True,'freshAuditTests':8},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed'},'planningDecision':{'status':'awaiting-user-decision','draft':str(r/'typed-expectation-proposal.md'),'approvedArtifactsReplaced':False,'same55Tasks':True,'Qwen05Only':True},'limitations':['No new semantic authority enabled. Qualified main/model-capability sources and all88compiled subjects restored exactly to predecessor; only notes/review/evidence added.33/55,22open,20/30/13,124scenarios/63criteria,not-attested.','Three semantic variants are rejected development experiments,not product or browser acceptance. The categorical variants rejected positives;binary variant admitted all9negative judgments. No browser action was dispatched.','Some stderr records interleave with native worker diagnostics. Summary distinguishes complete per-call records,terminal assertion totals and inference for a missing record;does not invent complete original records.','Actual Qwen tests use public synthetic corpus and direct native test runtime. They do not establish production catalog loading,full main/chat/UI,real multimodal evaluation or installed package/platform acceptance.','Typed expectation contract is a concrete draft pending user choice. It does not prove full-goal relevance by schema or remove5.2–5.4/9.4requirements. Goal remains active;independent work may continue.','Original models/runtimes verified unchanged. No alternate model,download,cloud account,commit,push or publication.']}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p.name!='validation.json'};write(r/'validation.json',v);assert all(sha(p)==h for p,h in v['sourceSha256'].items());assert all(sha(p)==h for p,h in v['evidenceSha256'].items());print(json.dumps({'sealed':True,'productRestored':True,'currentRust':596,'rejectedSemanticCalls':54,'progress':v['progress'],'planningDecision':v['planningDecision']['status']}))
