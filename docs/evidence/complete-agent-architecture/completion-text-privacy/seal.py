from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent;base=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=Path('docs/evidence/complete-agent-architecture/sdk-wire-payload-retirement/validation.json');old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,backup in [('src/core/browser_task_runtime.ts','runtime-before.ts'),('src/tests/browser_task_runtime.test.ts','tests-before.ts'),('src/scripts/smoke_ordinary_completion_delivery.cjs','producer-before.cjs')]:assert sha(root/backup)==old['sourceSha256'][p],p
assert sha(root/'runtime-before.js')==old['compiledSha256']['dist/core/browser_task_runtime.js']
assert sha(root/'baseline-audit-before.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
allowed={'src/core/browser_task_runtime.ts','src/tests/browser_task_runtime.test.ts','src/scripts/smoke_ordinary_completion_delivery.cjs'}
for p,h in old['sourceSha256'].items():
 if(p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p not in allowed:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():
 if p!='dist/core/browser_task_runtime.js':assert sha(p)==h,p
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
negative=read(root/'native-before/privacy-before-assert.json');ng=[r for r in negative['flow']if r['type']=='agent_completion_assessment'];secret='SYNTHETIC_PROTECTED_COMPLETION_492751'
assert len(ng)==1 and ng[0]['payload']['assessment']['completed']and secret in json.dumps(ng)
f=read(root/'native-before/frozen-before-run.json');assert f['scriptSha256']==sha(root/'producer-native-before.cjs')and f['compiledSha256']['dist/core/browser_task_runtime.js']==sha(root/'runtime-before.js')
assert not read(root/'native-before/failure.json')['passed']
assert '5 failed'in(root/'before.log').read_text()and '1 passed'in(root/'before.log').read_text()
assert '369 passed'in(root/'runtime-current.log').read_text()
rounds=root/'rounds-final';frozen=read(rounds/'matrix-frozen-before.json')
for p,h in frozen.items():assert sha(p)==h,p
receipts=read(rounds/'matrix-receipts.json');assert len(receipts)==18
for row in receipts:
 assert row['producerExitCode']==0 and row['passed']and row['proxyRequests']==0 and row['removed']and row['noOpenHandlesAtRemoval']and not Path(row['temporaryRoot']).exists()
 folder=rounds/f"{row['mode']}-{row['round']}";r=read(folder/'results.json')
 assert r['passed']and r['actualPreloadDeliveryAck']and not r['actualModelInference']and r['acceptance']=='not-attested'and r['physicalInputs']==0
 assert r['scriptSha256']==sha('src/scripts/smoke_ordinary_completion_delivery.cjs')and r['binarySha256']==old['candidateSha256']
 for p,h in r['sourceSha256'].items():assert sha(p)==h,p
 for p,h in r['compiledSha256'].items():assert sha(p)==h,p
 if row['mode']!='finish-control':
  assert r['noProtectedValueInRustRequestsOrCheckpointOrRenderer']and r['safeAnswerDelivered']and r['oneTaskPreserved']
  detail=read(folder/'privacy-before-assert.json');assert secret not in json.dumps(detail)
  assert detail['row']['payload']['state']['disposition']=='completed'
  assert not any(x['type']in ['model_download','model_download_start']for x in detail['flow'])
log=(root/'typescript-final.log').read_text();assert re.search(r'Test Files\s+225 passed',log)and re.search(r'Tests\s+4290 passed',log)
for p in ['build-final.log','lint.log','syntax.log','diff.log']:assert not(root/p).read_text().strip(),p
assert 'tsc --noEmit'in(root/'typecheck.log').read_text()and 'error TS'not in(root/'typecheck.log').read_text()
assert 'not-attested'in(root/'audit-final.log').read_text()and 'is valid'in(root/'openspec.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
tasks=(base/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==31
for task in ['2.6','5.4']:assert re.search(r'^- \[ \] '+re.escape(task)+' ',tasks,re.M)
new=[str(base/'completion-text-privacy-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'2.6 and 5.4 partial: minimize known protected completion free text before Rust; withhold unsafe answer/quote success; retain bounded internal metadata, public literal markers and typed control fields. Fix absent optional effect expectation in finish diagnostics.',
 'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'checks':{'typescript':{'passed':4290,'files':225,'newCases':13,'fresh':True},'runtimeTargeted':{'passed':369,'fresh':True},'typecheck':'passed','buildTs':'passed','buildPreload':'passed','lint':{'scope':'runtime, runtime tests and native producer','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed',
 'native':{'processes':18,'roundsPerMode':3,'modes':['answer','explanation','pending-requirement','redacted-answer','uncertain-quote','finish-control'],'allExit0':True,'actualElectronChatRuntimeRustSqlitePreloadAck':True,'pageReasoningPlannerConsentFocusFixtures':True,'actualModelInference':False,'proxyRequests':0,'downloadOperationsInRecordedFlow':0,'ownTemporaryRootsRemovedWithoutOpenHandles':True},
 'negative':{'unitBeforeFailed':5,'unitBeforePassed':1,'actualNativeUnsafeCompletionAndRawSyntheticSecretInRust':True,'nativeBeforeExit':1,'intermediatePageEnumTypoAndMockTypingAndUnbundledPreloadFailuresPreserved':True,'invalidQuoteNativeParserRejectedBeforeRpc':True},
 'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
 'candidateSha256':sha('target/release/oyvyo-agent'),'compiledSha256':{p:sha(p)for p in old['compiledSha256']},'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
 'limitations':['31/55 complete,24open,18/32/13,124scenarios/63criteria,not-attested. No task completion granted by this scoped increment.',
 'Known-value text minimization does not prove generic secret detection, arbitrary encodings/paraphrases, semantic citation support, response/synthesis quality or complete purpose/destination policy. The public-marker exception requires exact quoted public body text; no general semantic verification claimed.',
 'Native fixture has real chat/runtime/Rust/SQLite/renderer ACK but simulated page, reasoner, planner, consent and focus. No real Qwen/multimodal evaluation, main bootstrap, signed/installed distribution or release acceptance. Zero proxy requests is an observed configured-proxy measure, not an OS network-isolation claim.',
 'Initial unit/native failures and subsequent diagnostic/preload/fixture failures preserved. Invalid quote is already rejected by native observation parsing before RPC; final probe records this instead of pretending an unsafe uncertain assessment was forwarded. Full targeted runtime suite tested before the last producer-only assertion adjustment.',
 'User authorizes continuing on Mac; no Windows/Linux hosts or authorized real multimodal evaluator. External gates remain pending. Qwen0.5B fixed. No model download/replacement, cloud/account, signing/publication or commit. Prior intervention counterexamples remain unresolved.'],
 'evidenceSha256':{str(p):sha(p)for p in root.rglob('*')if p.is_file()and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
