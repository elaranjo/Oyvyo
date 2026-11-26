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
receipts=read(r/'native-processes.json')
assert len(receipts)==4 and all(i['passed']and i['exitCode']==0 and i['cases']==6 and i['rootRemovedAfterTerminalExit']and not i['remainingObservedPids']for i in receipts)
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json')
 assert d['passed']and len(d['cases'])==6 and d['frozenInputsUnchanged']and not Path(d['temporaryRoot']).exists()
 assert d['actualIsolatedDomAndBoundedAx']and d['actualProductionPrivatePageAdapter']and d['testOnlyFunctionExport']and d['scopeAndDocumentOwnershipFixture']and not d['actualChatModelOrOsInput']
 for p,h in d['frozenSha256'].items():
  assert sha(r/'before'/p if mode=='before'and p in delta else p)==h,(mode,p)
 assert {(row['kind'],row['withPrivateInputs'])for row in d['cases']}=={(k,v)for k in ['public','metadata','quoted-json']for v in [False,True]}
 for row in d['cases']:
  hidden=row['kind']!='public'
  assert row['passed']and row['rawAxContainsSyntheticSecret']==hidden and not row['renderedTextContainsSecret']and row['serviceCacheEmpty']
  assert row['emittedStructureContainsSecret']==(hidden and mode=='before')
  assert row['structureRedactionDeclared']==(hidden and mode=='current')
assert '8 failed'in(r/'tests-before-new-value.log').read_text()
assert '8 passed'in(r/'tests-before.log').read_text()
assert '408 passed (408)'in(r/'tests-after.log').read_text()
assert sha(r/'tests-regression.ts.txt')==sha('src/tests/browser_task_runtime.test.ts')
diff=''
for p,h in f['sourceSha256'].items():
 if p.startswith('src/')and sha(p)!=h:diff+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(diff)
summary={'newRuntimeTests':8,'beforeFailuresWithNewValueAfterInitialRead':8,'initialWarmValueCasesAlreadyPassed':8,'targetedRuntimeTests':408,'oldNativeLeakingCases':4,'currentElectronProcesses':3,'currentNativeCases':18,'currentSensitiveCasesRedacted':12,'currentPublicControls':6,'compiledDelta':delta,'scope':'partial2.6/9.2; actual isolated DOM+bounded AX+private page adapter,scope ownership fixture,no model/chat/OS input'}
(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
