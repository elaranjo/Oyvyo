from pathlib import Path
import json,hashlib,datetime,re
r=Path(__file__).resolve().parent;repo=Path.cwd();b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');old=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];changed=list(f['sourceSha256'])
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
for p,h in old['sourceSha256'].items():assert sha(r/'before'/p if p in changed else p)==h,p
compiled=read(r/'compiled-current.json');delta=read(r/'compiled-delta.json');assert len(compiled)==86 and set(delta['changed'])=={'dist/security/agent_context_privacy.js'}and not delta['added']and delta['nativeBinaryUnchanged']and not delta['packageRenewed']
for p,h in compiled.items():assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(r/'before'/p if p in delta['changed']else p)==h,p
assert re.search(r'Tests\s+4452 passed',(r/'typescript.log').read_text())and re.search(r'Test Files\s+230 passed',(r/'typescript.log').read_text())
assert '10 failed'in(r/'tests-before.log').read_text()and '147 passed'in(r/'tests-after-final.log').read_text()
assert 'error TS'not in(r/'typecheck.log').read_text()and 'tsc --noEmit'in(r/'typecheck.log').read_text()and not(r/'build.log').read_text().strip()and not(r/'diff.log').read_text().strip()
for name in ['lint','native-lint']:assert all(not row['messages']for row in read(r/(name+'.json')))and not(r/(name+'-stderr.log')).read_text().strip()
assert '8 passed'in(r/'audit-tests.log').read_text()
assert read(r/'audit.log')['classifications']==old['sourceClassifications']and read(r/'audit.log')['sourceFiles']==902 and read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}and 'is valid'in(r/'openspec.log').read_text()
assert len(re.findall(r'^- \[x\]',(b/'tasks.md').read_text(),re.M))==32
receipts=read(r/'native-processes.json');assert len(receipts)==4
roots=[]
for receipt in receipts:
 d=read(r/receipt['mode']/'results.json');old_component=receipt['mode']=='native-before';assert receipt['exitCode']==(1 if old_component else 0)and receipt['passed']==(not old_component)and receipt['profileRemoved']and receipt['cleanupAfterChildExit']
 assert d['cleanupOwnedByParent']and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()and d['parentCleanup']['performedAfterChildExit']and not d['parentCleanup']['ownRootProcessesAfterExit']and d['parentCleanup']['childExitCode']==receipt['exitCode']
 assert d['previousPrivacyComponent']==old_component and d['frozenInputsUnchanged']and not d['rustPlanner']and not d['actualProviderOrOsClipboard']and len(d['cases'])==7
 for p,h in d['frozenSha256'].items():assert sha(p)==h,p
 for case in d['cases']:
  assert case['commandDestinationUnchanged']
  if case['mode']=='public':assert case['passed']and case['admitted']and case['receiverRequests']==1 and case['receiverSawExpectedPayload']
  elif old_component:assert not case['passed']and case['admitted']and case['receiverRequests']==1 and case['receiverSawExpectedPayload']and case['encodedVisibleToModel']
  else:assert case['passed']and not case['admitted']and case['refusal']and case['receiverRequests']==0 and not case['receiverSawExpectedPayload']and not case['encodedVisibleToModel']
 roots.append(d['temporaryRoot'])
assert len(set(roots))==4
failed=read(r/'before-parent-cleanup/native-processes.json');assert failed[0]['passed']and not failed[0]['profileRemoved']
# Exact earlier producer frozen input is retained, not silently relabeled as current.
history=[]
for name in ['native-before','native-1']:
 d=read(r/'before-parent-cleanup'/name/'results.json');mapping={}
 for p,h in d['frozenSha256'].items():
  candidate=r/'before-parent-cleanup/verify_known_value_encodings.cjs'if p.endswith('/src/scripts/verify_known_value_encodings.cjs')else Path(p)
  assert sha(candidate)==h,(p,candidate);mapping[p]=str(candidate)
 assert not Path(d['temporaryRoot']).exists();history.append({'earlierRun':name,'mappings':mapping,'acceptedAsFinalCleanupProof':False})
for name in ['native-before','native-1','native-2','native-3']:
 d=read(r/'before-receiver-assertion'/name/'results.json');mapping={}
 for p,h in d['frozenSha256'].items():
  candidate=r/'before-receiver-assertion/verify_known_value_encodings.cjs'if p.endswith('/src/scripts/verify_known_value_encodings.cjs')else Path(p)
  assert sha(candidate)==h,(p,candidate);mapping[p]=str(candidate)
 assert not Path(d['temporaryRoot']).exists();history.append({'earlierRun':'before-receiver-assertion/'+name,'mappings':mapping,'acceptedAsFinalPayloadProof':False})
(r/'history-mappings.json').write_text(json.dumps(history,indent=2)+'\n')
new=['src/scripts/verify_known_value_encodings.cjs',str(b/'known-value-encodings-contract.md')];sources=dict(old['sourceSha256']);sources.update({p:sha(p)for p in changed+new})
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'2.6/9.2 partial: known-value Base64/Base64URL/hex privacy in text/observation/URL and final host navigation guard; bounded encoded prefixes','previousValidation':f['previousValidation'],'previousValidationSha256':sha(f['previousValidation']),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':old['sourceClassifications'],'acceptance':'not-attested','modelDecision':old['modelDecision'],'candidateSha256':old['candidateSha256'],'compiledSha256':compiled,'sourceSha256':sources,'checks':{'typescript':{'passed':4452,'files':230,'fresh':True,'newCases':12,'targetedPassed':147},'rust':{'passed':586,'ignored':9,'fresh':False,'sourcesAndBinaryUnchanged':True},'typecheck':'passed','build':'passed','lint':{'typeScriptFiles':3,'newCjsProducer':True,'errors':0,'warnings':0},'auditTests':{'passed':8,'fresh':True},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'previousComponentLeaks':6,'currentProcesses':3,'casesPerProcess':7,'privateDestinationBlocks':18,'receiverPayloadIndependentlyVerified':True,'publicDeliveries':3,'realChromiumActionAgentReceiver':True,'modelOrRustDecision':False,'profilesRemovedAfterTerminalExit':True,'commandsNeverRewritten':True}},'limitations':['32/55 tasks complete,23 open;18/32/13 source classifications;124scenarios/63origins;not-attested. Does not close full2.6/9.2.','Only reversible representations of already protected values>=4UTF-16 units;short values keep previous raw behavior. Arbitrary encodings,fragmentation,unknown secrets and all page network are not universally detected. No new executable private reference or consent.','Unit tests cover clipboard/file/PDF policy rejection,not actual OS clipboard or exported-file delivery. Native probe covers host boundary with synthetic approved scope and marker;no Rust/planner/provider or full chat-E2E acceptance. Prior component injection is not whole-old-product replay.','Initial native current functional pass failed parent cleanup:Chromium recreated a prematurely removed root. Preserved producer/results. Final parent waits terminal exit,checks matching-root processes and removes only owned profile. No kill.','One JS artifact changes;86tracked subjects,native Rustbinary unchanged. Previous real-Qwen/UI/package proofs remain historical for prior bytes. Rust586/9 inherited;4452TS fresh.','Qwen0.5B only;no alternative model/download,cloud,signing,commit or publication. External Windows/Linux/multimodal gates remain unavailable.'],'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'tests':4452,'files':230,'nativePrivateBlocks':18,'compiledSubjects':86,'progress':v['progress'],'acceptance':'not-attested'}))
