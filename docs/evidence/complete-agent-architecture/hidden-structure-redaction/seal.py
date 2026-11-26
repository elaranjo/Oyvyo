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
assert len(a['sourceSnapshot'])==942 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M)
tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text())
assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4612 passed (4612)'in(r/'typescript-full.log').read_text()and '233 passed (233)'in(r/'typescript-full.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log','build.log']:assert not(r/p).read_text().strip(),p
assert 'is valid'in(r/'openspec-strict.log').read_text()
assert read(r/'audit.log')['sourceFiles']==942
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256']
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6/9.2 partial: learn hidden values before structural/AX sanitization and projection in the production page adapter',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':read(r/'compiled-delta.json'),
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4612,'files':233,'fresh':True,'newTests':8,'targetedRuntimeTests':408},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'currentElectronProcesses':3,'casesPerProcess':6,'oldRuntimeInjectionProcess':1,'oldLeakingStructuralProjections':4,'currentSensitiveCasesRedacted':12,'currentPublicControls':6,'actualIsolatedDomBoundedAxAndPrivatePageAdapter':True,'allObservedDescendantsExitedBeforeRootRemoval':True}},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 'The first fixture already supplied hidden values during the first read and passed8cases;it did not reproduce the new-value condition. The corrected8cases introduce values after the initial read and failed before the product fix. Both test versions/logs preserved.',
 'Native probe uses actual isolated Chromium DOM,production bounded AX extraction and readAgentPage with only a private-function test export. Scope/document ownership is a standalone fixture,not full BrowserManager/task authority.',
 'Public synthetic metadata/JSON values echoed in AX prove this ordering defect;not universal detection of secrets,external resources,closed roots,arbitrary transforms or post-observation mutation.',
 'No model,chat visual flow,manual operator,OS dialog,file/clipboard destination,installed/signed package or Windows/Linux proof. The shared PageUnderstanding cache stays empty in tested agent capture.',
 'Only runtime JS changes among88compiled subjects;Rust and87others unchanged. Earlier packaged evidence remains historical. Rust counts inherited because product native sources/binary did not change.',
 'No model replacement/download,cloud operation,stage/commit/push/publication. Remaining privacy/tool/quality/distribution gates remain open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
assert all(sha(p)==h for p,h in v['sourceSha256'].items())
print(json.dumps({'sealed':True,'freshTs':4612,'sourceFiles':942,'changedCompiledSubjects':1,'currentNativeCases':18,'progress':v['progress']}))
