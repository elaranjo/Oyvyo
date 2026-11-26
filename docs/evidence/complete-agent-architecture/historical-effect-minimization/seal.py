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
assert len(a['sourceSnapshot'])==943 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M)
tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text())
assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4620 passed (4620)'in(r/'typescript-full.log').read_text()and '233 passed (233)'in(r/'typescript-full.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log','build-final.log']:assert not(r/p).read_text().strip(),p
assert 'is valid'in(r/'openspec-strict.log').read_text()
assert read(r/'audit.log')['sourceFiles']==943
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256']
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6/9.2 partial: current known private values re-minimize historical effect evidence and accepted history before effect/completion/triage requests',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':read(r/'compiled-delta.json'),
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4620,'files':233,'fresh':True,'newTests':8,'targetedWithPrivateRecovery':9},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'fresh':False,'runsThisIncrement':0,'previousNativeAndPackagedProofHistorical':True}},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 'Production runtime regressions use fixture sidecar/models/triage/screenshots/execution. Assertions inspect call arguments,not actual HTTP/provider/native/pixel quality or release behavior.',
 'Six old effect failures and two later accepted-history/completion failures preserved. A one-test private-reference regression was corrected with the reference-preserving sanitizer; original recovery assertion unchanged and included in9targeted passing tests.',
 'Current known values protect subsequent requests. No reversal of earlier transmission,universal secret detection or claim about newly learned values during an in-flight request. Other recovery/transport boundaries remain independently required.',
 'Historical before frame/fingerprint references are retired on new minimization loss;not proof of zeroization,all copies collected,or image leakage measured in native/GPU memory. Fixture before captures do not contain real private pixels.',
 'Only runtime JS changes among88compiled subjects;Rust and87others unchanged. Earlier native/packaged evidence remains historical. Rust counts inherited,not rerun.',
 'No model replacement/download,cloud operation,stage/commit/push/publication. Remaining privacy/tool/quality/distribution gates remain open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
assert all(sha(p)==h for p,h in v['sourceSha256'].items())
print(json.dumps({'sealed':True,'freshTs':4620,'sourceFiles':943,'changedCompiledSubjects':1,'nativeRunsThisIncrement':0,'progress':v['progress']}))
