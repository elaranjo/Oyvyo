from pathlib import Path
import json,hashlib,difflib
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());candidate=read(r/'current-candidate.json')['compiledSha256'];assert len(candidate)==88 and all(sha(p)==h for p,h in candidate.items());delta=[p for p,h in f['compiledSha256'].items()if candidate[p]!=h];assert set(delta)=={'dist/tools/page_tools_dispatcher.js','dist/tools/native_file_delivery.js','dist/tools/native_page_delivery.js'};assert all(sha(r/'before'/p)==f['compiledSha256'][p]for p in delta)
receipts=read(r/'native-processes.json');assert len(receipts)==4 and all(d['passed']and d['exitCode']==0 and d['rootRemovedAfterTerminalExit']and not d['remainingObservedPids']for d in receipts)
for mode,n in [('before',1),('current',1),('current',2),('current',3)]:
 d=read(r/f'{mode}-{n}/results.json');assert d['passed']and d['frozenInputsUnchanged']and len(d['cases'])==8;assert all(sha(p)==h for p,h in d['frozenSha256'].items());assert not Path(d['temporaryRoot']).exists()
 for row in d['cases']:
  assert row['passed']
  if row['change']in ['cancel','reload','close-tab','close-window']:assert row['destinationChanged']==(mode=='before')and row['originalPreserved']==(mode=='current')and row['noStagingRemaining']
  if row['change'].startswith('actual-page-'):assert row['actualChromiumSavePage']and row['actualFileAndFreshReadback']and row['bytes']>0
bad=read(r/'before-readback-field-fix/before-1/results.json');assert not bad['passed']and len(bad['cases'])==5 and 'undefined'in bad['error'];assert sha(r/'before-readback-field-fix/verify_native_export_dispatch_guard.cjs')==bad['frozenSha256'][str(Path('src/scripts/verify_native_export_dispatch_guard.cjs').resolve())];assert all(x['rootRemovedAfterTerminalExit']and not x['remainingObservedPids']for x in read(r/'before-readback-field-fix/native-processes.json'))
text=''
for p in f['sourceSha256']:
 if p.startswith('src/')and sha(p)!=f['sourceSha256'][p]:text+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(text)
summary={'beforeUnitFailures':7,'newContractTests':17,'targetedTests':174,'acceptedCurrentElectronProcesses':3,'currentNativeCases':24,'currentForbiddenOverwrites':0,'oldWriterForbiddenOverwrites':4,'actualPdfCapturesPerProcess':5,'actualChromiumPageFormatsPerProcess':['HTMLOnly','HTMLComplete','MHTML'],'pickerTaskAuthorityDocumentWitnessFixtures':True,'oldWriterInjectionOnly':True,'actualOsDialogOrModelOrFullChat':False,'allObservedDescendantsExitedBeforeRootRemoval':True,'compiledDelta':delta,'nativeBinaryUnchanged':candidate['target/release/oyvyo-agent']==f['compiledSha256']['target/release/oyvyo-agent'],'scope':'final synchronous owner/source guards before capture/publication/rename;not cancellation of already-submitted OS work or full2.6/8.2 acceptance'};(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
