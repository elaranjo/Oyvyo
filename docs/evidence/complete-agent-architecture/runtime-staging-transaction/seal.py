from pathlib import Path
import json,hashlib,re,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'native-runtime-preflight/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,n in [('src/scripts/stage_onnx_runtime.cjs','onnx-before.cjs'),('src/scripts/stage_vision_runtime.cjs','vision-before.cjs')]:assert sha(r/n)==old['sourceSha256'][p],p
assert sha(r/'baseline-audit-before.json')==old['sourceSha256'][str(b/'baseline-audit.json')]
for p,h in old['sourceSha256'].items():
 if(p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p not in ['src/scripts/stage_onnx_runtime.cjs','src/scripts/stage_vision_runtime.cjs']:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
for p,h in read(r/'sources-before.json').items():assert sha(p)==h,p
for directory,files in read(r/'active-resources-before.json').items():
 for name,h in files.items():assert sha(Path(directory)/name)==h,name
d=read(r/'cli-results.json');assert d['passed']and d['positiveRounds']==2 and d['positiveCommands']==4 and d['identicalPublishedBytes']and d['activeResourcesUnchanged']and d['currentNoLeftoverTransactionOrLease']and not d['nativeInference']and not d['foreignExecution']
assert [x['previousBytesPreserved']for x in d['faultRuns']]==[False,True]
assert all(x['exitCode']==1 and x['renameFaultInjected']and x['faultIsFixture']and x['actualOnnxPayloadAndPreviousRuntime']for x in d['faultRuns'])
assert d['faultRuns'][1]['remainingEntries']==['fault-receipt.json','onnxruntime']
assert 'Controlled activation rename failure'in(r/'fault-before.log').read_text()and 'Controlled activation rename failure'in(r/'fault-after.log').read_text()
for component in ['llama-runtime','onnxruntime']:
 m=read(r/(component+'-published-manifest.json'))
 assert m.get('release',m.get('version'))in ['b11800','1.30.0']
 for name,pin in m['files'].items():assert d['positiveContentSha256'][component+'/'+name]==pin['sha256']
c=read(r/'cleanup.json');assert c['removed']and c['noOpenHandlesAtRemoval']and not Path(c['ownedRoot']).exists()
log=(r/'typescript.log').read_text();assert re.search(r'Test Files\s+227 passed',log)and re.search(r'Tests\s+4323 passed',log)
assert '12 passed'in(r/'targeted.log').read_text()
for f in ['lint.log','syntax.log','diff.log']:assert not(r/f).read_text().strip(),f
assert 'tsc --noEmit'in(r/'typecheck.log').read_text()and 'error TS'not in(r/'typecheck.log').read_text()
assert 'is valid'in(r/'openspec.log').read_text()and 'not-attested'in(r/'audit.log').read_text()
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
a=read(b/'baseline-audit.json');assert a['counts']=={'implemented':18,'partial':32,'unproved':13}
t=(b/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',t,re.M))==32 and re.search(r'^- \[ \] 10\.1 ',t,re.M)
new=['src/scripts/runtime_staging_transaction.cjs','src/tests/runtime_staging_transaction.test.ts',str(b/'runtime-staging-transaction-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'10.1 partial: cooperative exclusive build-time runtime publication, previous directory retained through preparation, activation rollback or retained recovery set on failure. Not gap-free or power-loss atomicity.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
'checks':{'typescript':{'passed':4323,'files':227,'newCases':12,'fresh':True},'typecheck':'passed','lint':{'scope':'publisher, two stagers and tests','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','filesystemPublication':{'caseCount':12,'realSecondNodeProcessContention':True,'renameAndCleanupErrorsAreInjectedFixtures':True,'oldDirectoryReadableDuringPreparation':True,'activationFailureRestoresPrevious':True,'failedRollbackRetainsPreviousPreparedAndLease':True,'failedPostCommitCleanupNotReportedSuccess':True,'changedLeaseCannotPublishOrBeDeleted':True},'actualCli':{'oldAndNewOnnxCliExecutedWithOriginalModuleLocation':True,'actualPinnedOnnxAndExistingRuntime':True,'controlledActivationRenameFailure':True,'beforePreviousDirectoryAbsent':True,'afterPreviousBytesRestored':True,'positiveMacStagingCommands':4,'publishedBytesIdenticalAcrossTwoCycles':True,'activeCheckoutRuntimeBytesUnchanged':True,'onlyOwnedTestArtifactsRemoved':True,'modelInferenceOrForeignExecution':False},'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
'candidateSha256':old['candidateSha256'],'compiledSha256':old['compiledSha256'],'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
'limitations':['32/55,23open,18/32/13,124scenarios/63criteria,not-attested.No task promoted;10.1 remains open.',
'Two renames can expose a temporary absent destination. No power-loss/durable transaction, automatic stale-lease recovery, or availability/update guarantee for running workers. Existing lease blocks subsequent writers until ownership/recovery is inspected. The protocol coordinates cooperative publishers only.',
'Caller must validate payload/version/hash/ABI/license before completing prepare. The shared publisher checks regular directory/manifest, not semantic manifest truth. Cleanup failure after successful activation can leave new active plus old backup/lease and returns an error instead of success.',
'Controlled filesystem errors are fixtures, not actual Windows ACL or crash tests. CLI before/after uses real pinned Mac ONNX and isolated existing runtime; four positive Mac staging commands do not prove Windows/Linux native publication/loader/install. No model inference or renewed prior package-model acceptance.',
'Windows C++ dependencies, closure/loader/licensing/native acceptance, signatures, installation, global resource/quality and other-platform gates remain pending. Rust sources/binary and80compiled runtime modules unchanged,571/9Rust suite inherited not rerun. Official fixed runtime/license reads only; no model replacement/download, account/cloud, signing/publication or commit.'],
'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
