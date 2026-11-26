from pathlib import Path
import json,hashlib,re,datetime,subprocess,runpy
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for b in iter(lambda:stream.read(1048576),b''):h.update(b)
 return h.hexdigest()
runpy.run_path(str(r/'analyze.py'))
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);a=read(c/'baseline-audit.json');old=read(r/'before'/c/'baseline-audit.json')
assert a['counts']==old['counts']=={'implemented':20,'partial':30,'unproved':13}
assert [i['assessment']for i in a['items']]==[i['assessment']for i in old['items']]
assert len(a['sourceSnapshot'])==946 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M)
tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text())
assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4630 passed (4630)'in(r/'typescript-full.log').read_text()and '234 passed (234)'in(r/'typescript-full.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log','build.log']:assert not(r/p).read_text().strip(),p
assert 'is valid'in(r/'openspec-strict.log').read_text()
assert read(r/'audit.log')['sourceFiles']==946
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256']
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6/4.7/9.2 partial: count/per-record/aggregate field-string limits before isolated reader handoff; no partial authorizing observation on capacity loss',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':read(r/'compiled-delta.json'),
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4630,'files':234,'fresh':True,'newTests':10,'targeted':10},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'currentElectronProcesses':3,'casesPerProcess':8,'oldSourceProcess':1,'oldOversizedResultsAccepted':5,'currentOversizedRejected':15,'currentBoundaryControls':9,'actualChromiumIsolatedFieldsAndShadowRoot':True,'allObservedDescendantsExitedBeforeRootRemoval':True}},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 '4096records,65536UTF16string units per record,131072aggregate across roots. Counts metadata too. Capacity loss refuses the whole read,not a prefix represented as complete inspection.',
 'Limits bound returned field data,not browser DOM/NodeList allocation,all traversal/getter/style work,temporary native strings,serialized object overhead,total RSS or renderer responsiveness under every adversarial page.',
 'Five VM regressions and3positive controls;2runtime cases use unavailable/rejected read fixtures and deny observation/action/approval/capture. Native cases use real isolated Chromium fields/open shadow,public synthetic data,not chat/model/OS input/task authority.',
 'First native current run failed at the producer error-channel assertion because Electron hides renderer exceptions. Preserved with terminal cleanup. Final wrapper observes exact error inside isolated context without rewriting the reader. Missing runner preflight and missing-spy test failure also preserved;neither counts as product proof.',
 'Only runtime JS changes among88compiled subjects;Rust and87others unchanged. Earlier native packaged inference evidence remains historical. Rust counts inherited,not rerun.',
 'No new field pagination,model replacement/download,cloud operation,stage/commit/push/publication. Full privacy/lifecycle/quality/distribution gates remain open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
assert all(sha(p)==h for p,h in v['sourceSha256'].items())
print(json.dumps({'sealed':True,'freshTs':4630,'sourceFiles':946,'changedCompiledSubjects':1,'currentNativeCases':24,'progress':v['progress']}))
