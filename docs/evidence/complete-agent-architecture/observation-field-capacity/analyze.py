from pathlib import Path
import json,hashlib,difflib,subprocess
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
script="const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');const src=fs.readFileSync(process.argv[1],'utf8'),start=src.indexOf('exports.TASK_OBSERVATION = `'),end=src.indexOf('`;',start)+2;assert(start>=0&&end>1);const c={exports:{}};vm.runInNewContext(src.slice(start,end),c);assert.equal(c.exports.TASK_OBSERVATION,JSON.parse(fs.readFileSync(process.argv[2])).script);"
subprocess.run(['/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin/node','-e',script,str(r/'before'/delta[0]),str(r/'before/task-observation.json')],check=True)
receipts=read(r/'native-processes.json')
assert len(receipts)==4 and all(i['passed']and i['exitCode']==0 and i['cases']==8 and i['rootRemovedAfterTerminalExit']and not i['remainingObservedPids']for i in receipts)
old_producer=r/'before-error-channel/verify_observation_field_capacity.cjs'
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json');assert d['passed']and len(d['cases'])==8 and d['frozenInputsUnchanged']and not Path(d['temporaryRoot']).exists()
 assert d['actualIsolatedChromiumFieldsAndShadowRoot']and not d['actualChatModelOrAction']
 for p,h in d['frozenSha256'].items():
  resolved=r/'before'/p if mode=='before'and p in delta else old_producer if mode=='before'and Path(p).name=='verify_observation_field_capacity.cjs'else Path(p)
  assert sha(resolved)==h,(mode,p)
 assert len({row['kind']for row in d['cases']})==8
 for row in d['cases']:
  assert row['passed']and row['rejected']==(mode=='current'and row['oversized'])and row['noPartialObservationReturned']
  if row['rejected']:assert row['returnedFieldCount']is None and row['returnedStringUtf16Units']is None
  elif row['kind']=='count-boundary':assert row['returnedFieldCount']==4096
  elif row['kind']=='field-boundary':assert row['returnedStringUtf16Units']==65536
  elif row['kind']=='total-boundary':assert row['returnedStringUtf16Units']==131072
failed=read(r/'before-error-channel/current-1/results.json');assert not failed['passed']and failed['frozenInputsUnchanged']and len(failed['cases'])==1 and not Path(failed['temporaryRoot']).exists()
cleanup=read(r/'before-error-channel/native-processes.json')[-1];assert cleanup['exitCode']==1 and not cleanup['remainingObservedPids']and cleanup['rootRemovedAfterTerminalExit']
for p,h in failed['frozenSha256'].items():assert sha(old_producer if Path(p).name=='verify_observation_field_capacity.cjs'else p)==h,p
assert '5 failed | 3 passed (8)'in(r/'tests-before.log').read_text()
assert '10 passed | 416 skipped (426)'in(r/'tests-targeted.log').read_text()
assert 'not a spy'in(r/'tests-before-approval-spy.log').read_text()
assert "can't open file"in(r/'runner-before-preflight.log').read_text()
diff=''
for p,h in f['sourceSha256'].items():
 if p.startswith('src/')and sha(p)!=h:diff+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(diff)
summary={'newTests':10,'beforeCapacityFailures':5,'beforePositiveControls':3,'currentTargetedTests':10,'currentElectronProcesses':3,'currentNativeCases':24,'currentOverCapacityRejected':15,'currentBoundaryControls':9,'compiledDelta':delta,'scope':'partial2.6/4.7/9.2; bounds field strings/counts before host handoff;not full DOM/traversal/RSS or model/chat proof'}
(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
