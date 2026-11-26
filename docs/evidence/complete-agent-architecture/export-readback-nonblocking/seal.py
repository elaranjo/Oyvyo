from pathlib import Path
import json,hashlib,re,datetime
root=Path('docs/evidence/complete-agent-architecture/export-readback-nonblocking');base=Path('openspec/changes/complete-agent-architecture');prior=Path('docs/evidence/complete-agent-architecture/host-navigation-privacy/validation.json')
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();old=read(prior)
changed=sorted(p for p,h in old['sourceSha256'].items() if sha(p)!=h)
assert changed==sorted(['src/tools/native_file_delivery.ts','src/tests/native_file_delivery.test.ts']+[str(base/x) for x in ['baseline-audit.json','implementation-evidence.md','traceability.md','runtime-contract-inventory.md']]),changed
compiled_changed=sorted(p for p,h in old['compiledSha256'].items() if sha(p)!=h);assert compiled_changed==['dist/tools/native_file_delivery.js'],compiled_changed
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for snapshot,source,group in [('file-delivery-before.ts','src/tools/native_file_delivery.ts','sourceSha256'),('file-delivery-before.cjs','dist/tools/native_file_delivery.js','compiledSha256'),('previous-baseline-audit.json',str(base/'baseline-audit.json'),'sourceSha256')]:assert sha(root/snapshot)==old[group][source],snapshot
assert sha('target/release/oyvyo-agent')==old['candidateSha256'];assert all(sha(p)==h for p,h in old['sourceSha256'].items() if p.startswith('crates/'))
before=read(root/'native-before/results.json');fifo=before['cases'][0]
assert fifo['mode']=='fifo' and not fifo['settled'] and fifo['liveAtTimeout'] and fifo['terminationRequested'] and fifo['postExitChildAbsent'] and fifo['exit']['signal']=='SIGTERM'
assert fifo['openRequest']['fifo'] and not fifo['openRequest']['nonblocking'];assert before['temporaryDataRemoved']
assert before['frozenSha256'][str(root/'file-delivery-before.cjs')]==sha(root/'file-delivery-before.cjs')
for i in range(1,4):
 a=read(root/f'native-current-{i}/results.json');assert a['passed'] and len(a['cases'])==4 and a['temporaryDataRemoved'] and a['actualPosixFilesystem']
 for p,h in a['frozenSha256'].items():assert sha(p)==h,p
 for c in a['cases']:
  assert c['settled'] and c['passed'] and not c['terminationRequested'] and not c['liveAtTimeout'] and c['postExitChildAbsent'] and c['exit']=={'code':0,'signal':None},c
  assert c['openRequest']['nonblocking'] and c['result']['foreignPreserved'] and not c['result']['stagingRemaining']
  if c['mode']!='regular':assert c['result']['error']=={'name':'NativeFileDeliveryError','committed':True},c
for name,count in [('pdf-regression',5),('page-regression',6)]:
 a=read(root/name/'results.json');assert a['passed'] and len(a['cases'])==count and a['ownerDestroyed'] and a['saveDialogResultFixture'] and not a['actualOsDialog']
 for p,h in read(root/name/'frozen-before-run.json')['frozenSha256'].items():assert sha(p)==h,p
pdf=read(root/'pdf-regression/results.json')['cases'][0];assert sha(root/'pdf-regression/delivered.pdf')==pdf['sha256']
assert '68 passed' in (root/'targeted.log').read_text()
ts=re.sub(r'\x1b\[[0-9;]*m','',(root/'typescript.log').read_text());assert re.search(r'Test Files\s+220 passed',ts) and re.search(r'Tests\s+4147 passed',ts),ts[-1000:]
for f in ['build.log','typecheck.log','lint.log','diff.log']:assert not (root/f).read_text().strip(),f
assert 'not-attested' in (root/'audit.log').read_text();matrix=read(root/'matrix.log');assert matrix=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'valid' in (root/'openspec.log').read_text().lower();assert read(root/'cleanup.json')['removed'] and read(root/'cleanup.json')['liveReferences']==0
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
sources={p:sha(p) for p in old['sourceSha256']}
for p in [str(base/'export-readback-nonblocking-contract.md'),'src/scripts/verify_export_readback_nonblocking.cjs']:sources[p]=sha(p)
seal={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'2.6/4.7/8.2partial: postcommit native file readback uses O_NONBLOCK/O_NOFOLLOW to reject a substituted writerless FIFO without waiting for a writer. committed:true preserved; own handle/staging cleaned, destination/foreign files preserved.',
 'contract':str(base/'export-readback-nonblocking-contract.md'),'previousValidation':str(prior),'previousValidationSha256':sha(prior),
 'originalPlanningApproval':old['originalPlanningApproval'],'modelDecision':old['modelDecision'],'progress':old['progress'],'completedThisIncrement':[],
 'sourceClassifications':audit['counts'],'acceptance':'not-attested','changedPriorSources':changed,'changedPriorCompiled':compiled_changed,'candidateSha256':old['candidateSha256'],'nativeBinaryUnchanged':True,
 'checks':{'typescript':{'passed':4147,'files':220,'fresh':True},'targeted':{'passed':68,'files':2,'newCases':1},'previousFifoProcessLivePendingOpenThenOwnParentTerminated':True,'nativeFilesystemRounds':3,'nativeFilesystemCases':12,'nativePdfSharedServiceCases':5,'nativePageSharedServiceCases':6,'rust':{'passed':545,'ignored':8,'fresh':False,'sourceAndBinaryUnchangedFromPreviousSeal':True},'typecheck':'passed','lint':'2changed TypeScript files passed','build':'tsc passed','audit':'passed','matrix':matrix,'openSpecStrict':'passed','diff':'passed'},
 'historicalProvenance':{'allPriorEvidenceBytesUnchanged':True,'snapshotSourceCompiledAuditMatchPriorSeal':True,'priorIsolatedWriterSnapshotNotWholeApplicationReplay':True,'inventoryRefreshDoesNotRenewHistoricalProof':True},
 'limitations':['POSIX FIFO filesystem proof on current host only. O_NONBLOCK does not make every disk/network/device operation cancellable; no overall latency baseline or universal race/security claim.','PDF/page capture and artifact readback are real, save picker result is fixture; no actual OS chooser, agent model/chat/installed package or other-platform acceptance. Public synthetic artifacts only, no private artifact exfil/privacy closure claim.','Rust545/8ignored inherited under unchanged source/binary.30/55 and18/32/13 unchanged;onlyQwen0.5B;no alternate download/cloud/account/staging/commit/signing/publication.'],
 'sourceSha256':sources,'compiledSha256':{p:sha(p) for p in old['compiledSha256']},'evidenceSha256':{str(p):sha(p) for p in root.rglob('*') if p.is_file() and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(seal,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'checks':seal['checks'],'changedSources':changed},indent=2))
