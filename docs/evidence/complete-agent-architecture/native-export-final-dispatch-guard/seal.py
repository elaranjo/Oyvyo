from pathlib import Path
import json,hashlib,re,datetime,subprocess
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());a=read(c/'baseline-audit.json');old=read(r/'before'/c/'baseline-audit.json');assert a['counts']==old['counts']=={'implemented':20,'partial':30,'unproved':13};assert [i['assessment']for i in a['items']]==[i['assessment']for i in old['items']];assert len(a['sourceSnapshot'])==936 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M);tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text());assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4566 passed (4566)'in(r/'typescript-full.log').read_text()and '233 passed (233)'in(r/'typescript-full.log').read_text();assert '174 passed (174)'in(r/'tests-after-final.log').read_text();assert '7 failed'in(r/'tests-before.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log','build.log']:assert not(r/p).read_text().strip()
assert 'is valid'in(r/'openspec-strict.log').read_text();assert read(r/'audit.log')['sourceFiles']==936;assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256'];assert len(compiled)==88 and all(sha(p)==h for p,h in compiled.items());delta=[p for p,h in f['compiledSha256'].items()if compiled[p]!=h];assert delta==read(r/'compiled-delta.json')and set(delta)=={'dist/tools/native_file_delivery.js','dist/tools/native_page_delivery.js','dist/tools/page_tools_dispatcher.js'};assert all(sha(r/'before'/p)==f['compiledSha256'][p]for p in delta)
receipts=read(r/'native-processes.json');assert len(receipts)==4 and all(d['passed']and d['exitCode']==0 and d['rootRemovedAfterTerminalExit']and not d['remainingObservedPids']for d in receipts)
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json');assert d['passed']and d['frozenInputsUnchanged']and len(d['cases'])==8 and all(sha(p)==h for p,h in d['frozenSha256'].items())and not Path(d['temporaryRoot']).exists()
 for row in d['cases']:
  if row['change']in ['cancel','reload','close-tab','close-window']:assert row['destinationChanged']==(mode=='before')and row['originalPreserved']==(mode=='current')and row['noStagingRemaining']
bad=read(r/'before-readback-field-fix/before-1/results.json');assert not bad['passed']and len(bad['cases'])==5 and 'undefined'in bad['error'];assert sha(r/'before-readback-field-fix/verify_native_export_dispatch_guard.cjs')==bad['frozenSha256'][str(Path('src/scripts/verify_native_export_dispatch_guard.cjs').resolve())];assert all(i['rootRemovedAfterTerminalExit']and not i['remainingObservedPids']for i in read(r/'before-readback-field-fix/native-processes.json'))
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6/8.2/9.2 partial: final synchronous owning lease/source guards before native PDF/page capture,resource publication and file rename',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':delta,
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4566,'files':233,'fresh':True,'newTests':17},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'currentElectronProcesses':3,'casesPerCurrentProcess':8,'oldWriterInjectionProcess':1,'oldForbiddenOverwrites':4,'currentForbiddenOverwrites':0,'actualNativePdfAndChromiumPageCapture':True,'actualFilesystemDeliveryAndReadback':True,'pickerAuthorityDocumentWitnessFixtures':True,'allObservedDescendantsExitedBeforeRootRemoval':True}},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 'Guard is synchronous in JS before submitting the native request;does not cancel already-submitted OS effects. Keep committed/assetsPublished and delivery uncertainty;no destructive rollback of published files/assets.',
 'Async policy/authorization checks remain mandatory;final synchronous guard covers captured source/lease/signal available at dispatch,not an atomic transaction between arbitrary async policy and OS.',
 '17new tests include real temporary filesystem with declared microtask injection and dispatcher/authority fixtures. Three Electron processes use real capture/lifecycle/filesystem with fixture picker,authority and document witness;no OS chooser,chat,model,installed/signed app or other platform proof.',
 'Before native mode injects only the preserved old writer into current service;four real late destination overwrites reproduced,not a full old-product claim. Initial partial native run failed from verifier using wrong page readback field;kept with its source and clean parent removal.',
 'Only three tracked JS modules changed;other85compiled subjects/native binary unchanged. Earlier packaged/current-candidate evidence remains scoped to its historical bytes;not renewed as if it contained this fix.',
 'Required full minimization/destination/tool/planning/quality/platform/release coverage remains pending. No model/runtime replacement,download,cloud operation,stage/commit/push/publication.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'};(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');assert all(sha(p)==h for p,h in v['sourceSha256'].items());print(json.dumps({'sealed':True,'freshTs':4566,'sourceFiles':936,'changedCompiledSubjects':3,'currentNativeCases':24,'progress':v['progress']}))
