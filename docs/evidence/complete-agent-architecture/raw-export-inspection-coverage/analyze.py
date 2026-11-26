from pathlib import Path
import json,hashlib,difflib
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());m=read(r/'current-candidate.json')['compiledSha256'];assert len(m)==88 and all(sha(p)==h for p,h in m.items());assert [p for p,h in f['compiledSha256'].items()if m[p]!=h]==['dist/security/agent_context_privacy.js'];assert sha(r/'before/dist/security/agent_context_privacy.js')==f['compiledSha256']['dist/security/agent_context_privacy.js'];assert len(read(r/'native-processes.json'))==4 and all(i['passed']and i['exitCode']==0 and i['rootRemovedAfterTerminalExit']and not i['remainingObservedPids']for i in read(r/'native-processes.json'))
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json');assert d['passed']and len(d['cases'])==4 and d['frozenInputsUnchanged']and all(sha(p)==h for p,h in d['frozenSha256'].items())and not Path(d['temporaryRoot']).exists()
 for row in d['cases']:
  assert row['passed']and row['urlCopyAndShareStillAllowed']and not row['observedContextContainsSecret'];assert row['pdfAllowed']==(row['kind']=='public'or mode=='before')and row['pageAllowed']==row['pdfAllowed'];assert row['nativeCaptureCalls']==int(row['pdfAllowed']);assert row['pdfContainsUnobservedSecret']==(row['kind']!='public'and mode=='before')
initial=read(r/'initial-counterexample/before-1/results.json');assert initial['passed']and read(r/'initial-counterexample/cleanup.json')['rootRemovedAfterTerminal'];assert sha(r/'initial-counterexample/verify_raw_export_coverage.cjs')==initial['frozenSha256'][str(Path('src/scripts/verify_raw_export_coverage.cjs').resolve())]
text=''
for p,h in f['sourceSha256'].items():
 if p.startswith('src/')and sha(p)!=h:text+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(text);summary={'beforeUnitFailures':11,'newUnitPolicyTests':12,'newRuntimeTests':9,'targetedTests':483,'oldUnobservedSyntheticSecretsInActualPdfs':3,'currentElectronProcesses':3,'currentNativeCases':12,'currentBlockedIncompleteSources':9,'currentAllowedPublicPdfSources':3,'currentUrlOnlyAllowedCases':12,'compiledDelta':['dist/security/agent_context_privacy.js'],'scope':'host recorded top-level rendered source coverage before selection;not complete proof for hidden markup/resources/print-only data,arbitrary secrets or full2.6 acceptance'};(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
