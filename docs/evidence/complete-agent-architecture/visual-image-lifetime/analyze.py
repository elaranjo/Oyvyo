from pathlib import Path
import json,hashlib
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());assert all(sha(p)==h for p,h in f['compiledSha256'].items())
rows=[]
for n in range(1,4):
 d=read(r/f'round-{n}/results.json');assert d['passed']and d['childExitCode']==0 and d['temporaryRootRemoved']and not d['remainingWorkerPids'];assert d['native']['actualProcessingBeforeCancel']and d['native']['workersGoneBeforeSidecarExit']and d['native']['gracefulSidecarExit'];assert d['frozen']['producerSha256']==sha('src/scripts/verify_visual_image_lifetime.cjs');assert d['frozen']['profileHelperSha256']==sha('src/scripts/browser_benchmark_process.cjs');assert d['frozen']['llamaRuntimeSha256']==sha('build-resources/llama-runtime/llama-server');assert d['frozenUnchanged'];assert len(d['snapshots'])==7;assert all((s['matchingStrings']>0 if s['name'].endswith('positive')else s['matchingStrings']==0)for s in d['snapshots']);rows.append({'round':n,'positiveControls':2,'retiredSnapshots':5,'nativeSuccess':True,'nativeProcessingThenCancel':True,'normalExit':True,'profileRemoved':True})
pins=read('docs/evidence/complete-agent-architecture/macos-qwen-ui-load/artifacts-after.json');models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models');assert all(sha(models/p)==h for p,h in pins['modelPins'].items());assert all(sha(p)==h for p,h in pins['runtimeSha256'].items());out={'runs':rows,'originalModelsMetadataRuntimesUnchanged':True,'compiledSubjectsUnchanged':88,'modelPins':pins['modelPins'],'runtimeSha256':pins['runtimeSha256'],'scope':'public PNG Base64 first1024characters in reachable V8 heap strings after explicitGC; not native memory, fragments, bytes zeroization, browser frames, GPU or prolonged-session proof'};(r/'analysis.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(rows))
