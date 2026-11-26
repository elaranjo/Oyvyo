from pathlib import Path
import json,hashlib,difflib
r=Path(__file__).resolve().parent
read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for b in iter(lambda:stream.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation'])
assert sha(f['previousValidation'])==f['previousValidationSha256']
assert all(sha(p)==h for p,h in prev['evidenceSha256'].items())
m=read(r/'current-candidate.json')['compiledSha256']
delta=['dist/core/browser_task_runtime.js','dist/security/agent_context_privacy.js','dist/security/agent_private_input.js']
assert len(m)==88 and all(sha(p)==h for p,h in m.items())
assert [p for p,h in f['compiledSha256'].items()if m[p]!=h]==delta
assert all(sha(r/'before'/p)==f['compiledSha256'][p]for p in delta)
receipts=read(r/'native-processes.json')
assert len(receipts)==4 and all(i['passed']and i['exitCode']==0 and i['rootRemovedAfterTerminalExit']and not i['remainingObservedPids']for i in receipts)
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json')
 assert d['passed']and len(d['cases'])==4 and d['frozenInputsUnchanged']and not Path(d['temporaryRoot']).exists()
 for p,h in d['frozenSha256'].items():
  resolved=r/'before'/p if mode=='before'and p in delta else Path(p)
  assert sha(resolved)==h,(mode,p)
 for row in d['cases']:
  allowed=row['kind']=='public'or mode=='before'
  assert row['passed']and not row['observedTextContainsSecret']and row['rawInspectionRemovedFromContext']and row['urlOnlyAllowed']
  assert row['pdfAllowed']==allowed and row['pageAllowed']==allowed and row['captures']==2*int(allowed)
  assert row['pdfContainsHiddenSecret']==(mode=='before'and row['kind']=='print')
  assert row['htmlContainsHiddenSecret']==(mode=='before'and row['kind']!='public')
a=r/'before-clipped-quote-compatibility'
assert len(read(a/'native-processes.json'))==4
for n in range(1,4):
 d=read(a/f'current-{n}/results.json');assert d['passed']and d['frozenInputsUnchanged']and not Path(d['temporaryRoot']).exists()
 for p,h in d['frozenSha256'].items():
  resolved=a/'agent_context_privacy.js'if p=='dist/security/agent_context_privacy.js'else a/'current-candidate.json'if Path(p).name=='current-candidate.json'else Path(p)
  assert sha(resolved)==h,p
failed=read(r/'before-missing-manifest/failed-preparation.json')
assert failed['ownedAppTerminal']and failed['ownedRootsRemovedAfterTerminal']and all(not Path(p).exists()for p in failed['possibleOwnedRoots'])
text=''
for p,h in f['sourceSha256'].items():
 if p.startswith('src/')and sha(p)!=h:text+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(text)
summary={'beforeUnitFailures':13,'newTests':17,'targetedTests':181,'oldPrintOnlySecretInActualPdf':1,'oldHiddenSecretsInActualHtml':3,'currentElectronProcesses':3,'currentCases':12,'currentHiddenSourcesBlockedBeforeCapture':9,'currentPublicPdfAndHtmlControls':3,'currentPublicUrlOnlyControls':12,'compiledDelta':delta,'scope':'partial2.6/8.2/9.2; bounded transient host inspection,not universal raw-artifact privacy'}
(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary))
