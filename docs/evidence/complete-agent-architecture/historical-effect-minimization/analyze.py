from pathlib import Path
import json,hashlib,difflib
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for b in iter(lambda:stream.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation'])
assert sha(f['previousValidation'])==f['previousValidationSha256']
assert all(sha(p)==h for p,h in prev['evidenceSha256'].items())
m=read(r/'current-candidate.json')['compiledSha256'];delta=['dist/core/browser_task_runtime.js']
assert len(m)==88 and all(sha(p)==h for p,h in m.items())
assert [p for p,h in f['compiledSha256'].items()if m[p]!=h]==delta
assert sha(r/'before'/delta[0])==f['compiledSha256'][delta[0]]
assert '6 failed'in(r/'tests-before.log').read_text()
assert '2 failed'in(r/'tests-before-completion.log').read_text()
assert '1 failed | 415 passed (416)'in(r/'tests-before-reference-preservation.log').read_text()
assert "binds restored private references"in(r/'tests-before-reference-preservation.log').read_text()
assert '9 passed | 407 skipped (416)'in(r/'tests-targeted-final.log').read_text()
diff=''
for p,h in f['sourceSha256'].items():
 if p.startswith('src/')and sha(p)!=h:diff+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(diff)
summary={'newRuntimeTests':8,'beforeEffectFailures':6,'beforeCompletionHistoryFailures':2,'intermediatePrivateReferenceRegression':1,'finalTargetedIncludingRecovery':9,'currentNativeRuns':0,'compiledDelta':delta,'scope':'partial2.6/9.2; production runtime with sidecar/models/triage/screenshots/execution fixtures; current known values minimize later effect/completion requests,not earlier transmitted bytes'}
(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
