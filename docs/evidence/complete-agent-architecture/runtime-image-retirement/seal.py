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
assert len(a['sourceSnapshot'])==948 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M)
tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text())
assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4645 passed (4645)'in(r/'typescript-full.log').read_text()and '234 passed (234)'in(r/'typescript-full.log').read_text()
assert '58 passed (58)'in(r/'chat-fixture-final.log').read_text()
assert '478 passed; 0 failed; 9 ignored'in(r/'rust-full.log').read_text()and '118 passed; 0 failed'in(r/'rust-full.log').read_text()
for p in ['typecheck-final.log','lint-final.log','diff.log','build-final.log']:assert not(r/p).read_text().strip(),p
assert 'is valid'in(r/'openspec-strict.log').read_text()
assert read(r/'audit.log')['sourceFiles']==948
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256'];summary=read(r/'summary.json')
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'4.7/7.1/9.2 partial: runtime capture image retirement and physical-source/revision guard,including actual chat adapter forwarding',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':summary['compiledDelta'],
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4645,'files':234,'fresh':True,'newTests':15,'targeted':15,'chatFixtureTests':58},'rust':{'passed':596,'ignored':9,'fresh':True,'sidecar':478,'core':118},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':summary},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 'Thirty final isolated Electron processes:five modes x three runs x CDP/native capture callback. Actual Chromium/runtime/SDK/Rust/HTTP;planner,assessor,capability,grounding,consent controlled;no real model or full main-chat UI.',
 'Thirty positive Base64 controls,sixty retired heaps without captured1024character prefixes,fifteen native wrapper positive controls,thirty retired native heaps without tracked live NativeImage/Buffer wrappers. Not zeroization/native GPU memory/arbitrary fragments or encodings/all profiles or providers.',
 'Native callback body extracted unchanged by AST from frozen dist/main.js;tab lookup adapter and WeakRef capture observers declared. GC/heap snapshots and color flags make these unsuitable as performance evidence.',
 'All observed native PIDs absent and temporary roots removed after derivation;raw heaps/PNGs not retained. Sidecar individual exit code not recorded by this producer;component shutdown proofs remain separate.',
 'Early live-source fixture failure,UnknownVizError first-attempt control failure,and full/chat test failures preserved. A suite started before audit reconciliation read stale main/chat.ts provenance;its1failure/4644passes is preserved separately,and8audit tests passed after reconciliation without source changes. Final full suite rerun only after the audit settled. Missing real-chat forwarding corrected;old30process matrix archived before-chat-bridge;final30rerun against all88current subjects.',
 'Three compiled JS subjects changed;85others and Rust binary unchanged. Fresh Rust596/9ignored;earlier installed/model/platform proofs historical,not promoted to current full-product acceptance.',
 'No model replacement/download,cloud operation,stage/commit/push/publication. Full privacy/lifecycle/quality/distribution gates remain open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');assert all(sha(p)==h for p,h in v['sourceSha256'].items());print(json.dumps({'sealed':True,'freshTs':4645,'sourceFiles':948,'changedCompiledSubjects':3,'nativeProcesses':30,'progress':v['progress']}))
