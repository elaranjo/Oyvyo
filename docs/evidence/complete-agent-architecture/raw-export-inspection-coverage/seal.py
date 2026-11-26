from pathlib import Path
import json,hashlib,re,datetime,subprocess
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());a=read(c/'baseline-audit.json');old=read(r/'before'/c/'baseline-audit.json');assert a['counts']==old['counts']=={'implemented':20,'partial':30,'unproved':13};assert [i['assessment']for i in a['items']]==[i['assessment']for i in old['items']];assert len(a['sourceSnapshot'])==938 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M);tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text());assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4587 passed (4587)'in(r/'typescript-full.log').read_text()and '233 passed (233)'in(r/'typescript-full.log').read_text();assert '483 passed (483)'in(r/'tests-after-final.log').read_text()and '11 failed'in(r/'tests-before.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log','build.log']:assert not(r/p).read_text().strip()
assert 'is valid'in(r/'openspec-strict.log').read_text();assert read(r/'audit.log')['sourceFiles']==938;assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256'];assert len(compiled)==88 and all(sha(p)==h for p,h in compiled.items());assert [p for p,h in f['compiledSha256'].items()if compiled[p]!=h]==['dist/security/agent_context_privacy.js'];assert sha(r/'before/dist/security/agent_context_privacy.js')==f['compiledSha256']['dist/security/agent_context_privacy.js'];assert len(read(r/'native-processes.json'))==4 and all(d['passed']and d['exitCode']==0 and d['rootRemovedAfterTerminalExit']and not d['remainingObservedPids']for d in read(r/'native-processes.json'))
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json');assert d['passed']and len(d['cases'])==4 and d['frozenInputsUnchanged']and all(sha(p)==h for p,h in d['frozenSha256'].items())and not Path(d['temporaryRoot']).exists()
 for row in d['cases']:
  assert row['passed']and row['urlCopyAndShareStillAllowed']and not row['observedContextContainsSecret'];assert row['pdfAllowed']==(row['kind']=='public'or mode=='before')and row['pageAllowed']==row['pdfAllowed'];assert row['nativeCaptureCalls']==int(row['pdfAllowed']);assert row['pdfContainsUnobservedSecret']==(row['kind']!='public'and mode=='before')
initial=read(r/'initial-counterexample/before-1/results.json');assert initial['passed']and read(r/'initial-counterexample/cleanup.json')['rootRemovedAfterTerminal'];assert sha(r/'initial-counterexample/verify_raw_export_coverage.cjs')==initial['frozenSha256'][str(Path('src/scripts/verify_raw_export_coverage.cjs').resolve())]
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6/8.2/9.2 partial: host-only pre-selection rendered inspection eligibility for raw PDF/page exports, with iframe/shadow native counterexamples',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':['dist/security/agent_context_privacy.js'],
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4587,'files':233,'fresh':True,'newTests':21},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'currentElectronProcesses':3,'casesPerProcess':4,'oldPolicyInjectionProcess':1,'oldRawPdfsWithUnobservedSyntheticSecrets':3,'currentIncompleteSourcesBlockedBeforeCapture':9,'currentPublicPdfControls':3,'currentPublicUrlOnlyControls':12,'actualIsolatedDomAndPdfTextExtraction':True,'allObservedDescendantsExitedBeforeRootRemoval':True}},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 'Host-only boolean qualifies coverage of the current rendered text/form reader before selection. Missing/truncated/multi-root/frame/shadow/virtualized inspection is not promoted by mutable metadata. It is not a certificate that arbitrary raw HTML/archive/PDF contains no secret.',
 'Hidden markup,script/meta/resource serialization,print-only CSS,undetected closed roots,arbitrary secrets and post-snapshot changes remain required areas of2.6. No complete reader for frames/shadow or broader export authorization introduced.',
 'Context/field excerpt reduction after a complete inspected source remains allowed. URL copy/share use their separate sanitized URL/origin policy,not body export;no clipboard mutation/share destination or OS chooser executed in this probe.',
 'Native probe uses actual isolated Chromium TASK_OBSERVATION,host sanitization/selection and PDF/pdftotext;only public synthetic fixture values. Direct component calls,not chat/model/authorization/full delivery or installed/signed/multi-platform proof.',
 'Initial counterexample had tool-confirmed exit and root cleanup but did not sample descendants;kept separately. Four later supervised processes establish the stated parent cleanup protocol.',
 'Only privacy JS changed among88tracked subjects. Rust/task-runtime/other87compiled bytes unchanged. Earlier packaged evidence is historical and not renewed as containing this fix.',
 'No download/model replacement,cloud operation,stage/commit/push/publication. Fullprivacy/tool/quality/distribution scope remains open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'};(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');assert all(sha(p)==h for p,h in v['sourceSha256'].items());print(json.dumps({'sealed':True,'freshTs':4587,'sourceFiles':938,'changedCompiledSubjects':1,'currentNativeCases':12,'progress':v['progress']}))
