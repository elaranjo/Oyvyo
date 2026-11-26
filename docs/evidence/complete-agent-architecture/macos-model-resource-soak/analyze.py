from pathlib import Path
import json,hashlib,math,statistics
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());assert all(sha(p)==h for p,h in f['compiledSha256'].items())
d=read(r/'run/results.json');receipt=read(r/'process.json');assert receipt['exitCode']==0 and d['passed']and d['normalNativeExit']and d['profileRemovedAfterExit']and not d['remainingOwnedPids'];assert len(d['cycles'])==12 and d['elapsedSoakMs']>=1200000;assert d['configuration']==read(r/'configuration.json');assert all(sha(p)==h for p,h in d['frozenSha256'].items());assert d['retention']['status']=='no-growth-above-declared-tolerance'
for i,c in enumerate(d['cycles']):
 assert c['cycle']==i+1 and c['actualQwenAndShowui']and c['releasedWorkers']and c['emptyQueues']and c['layaReady']and len(c['workerPids'])==2 and len(c['postRelease'])==3
 assert(c.get('processingBeforeCancel')if i%2 else c.get('actualWarmVision'))
 assert c['startedMs']>=i*100000 and c['finishedMs']>=c['startedMs']+15000
 for s in c['postRelease']:
  assert all(math.isfinite(s[k])and s[k]>=0 for k in ['rssMiB','heapUsedMiB','externalMiB','arrayBuffersMiB']);assert not any(p['type']=='native-model-worker'for p in s['processes'])
raw=read(r/'run/resource-samples.json');assert len(raw)>=1100;gaps=[b['elapsedMs']-a['elapsedMs']for a,b in zip(raw,raw[1:])];assert all(g>=0 for g in gaps)
summary={'elapsedSoakMs':d['elapsedSoakMs'],'sameHostPid':d['hostPid'],'sameSidecarPid':d['nativePid'],'cycles':12,'QwenSuccessfulKnownJsonCalls':12,'ShowuiSuccessfulCalls':18,'ShowuiProcessingThenCancelledCalls':6,'postReleaseSamples':36,'retention':d['retention'],'sampler':{'samples':len(raw),'nominalIntervalMs':1000,'maximumObservedGapMs':max(gaps),'gapsOverFiveSeconds':sum(g>5000 for g in gaps),'rawProcessIdentityAndCountersRetained':True},'scope':'20minute single SDK host/sidecar,public fixed PNG/query and bounded JSON,12mixed active/idle load/unload cycles;no UI/quality/all-platform/absolute leak absence claim'};(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
pins=read('docs/evidence/complete-agent-architecture/macos-showui-resource-baseline/artifacts-after.json');models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models');assert all(sha(models/p)==h for p,h in pins['modelPins'].items());assert all(sha(p)==h for p,h in pins['runtimeSha256'].items());(r/'artifacts-after.json').write_text(json.dumps(pins,indent=2)+'\n');print(json.dumps(summary))
