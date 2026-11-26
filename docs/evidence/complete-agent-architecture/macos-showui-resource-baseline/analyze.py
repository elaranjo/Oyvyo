from pathlib import Path
import json,hashlib,math
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
def stats(v):
 v=sorted(v);m=sum(v)/len(v);return dict(n=len(v),p50=v[math.ceil(.5*len(v))-1],p95=v[math.ceil(.95*len(v))-1],min=v[0],max=v[-1],mean=m,stddev=(sum((x-m)**2 for x in v)/len(v))**.5)
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());assert all(sha(p)==h for p,h in f['compiledSha256'].items());runs=[]
for n in range(1,4):
 d=read(r/f'round-{n}/results.json');assert d['passed']and d['profileRemovedAfterExit']and d['normalNativeExit']and not d['remainingOwnedPids']and d['frozenInputsUnchanged'];assert all(sha(p)==h for p,h in d['frozenSha256'].items());assert d['panelOpenDidNotLoadVision']and d['layaGoldenBefore']and d['layaGoldenAfter']and d['workerGoneBeforeSidecarExit'];assert len(d['phases'])==3 and len({p['workerPid']for p in d['phases']})==1;assert all(p['nonemptyGroundingOutput']for p in d['phases']);runs.append(d)
summary={'method':'nearest-rank descriptive p50/p95, population stddev; first call absent worker vs same-worker repeated public identical PNG/query, uncontrolled OS cache/background apps;200ms ps instrumentation included;no browser/UI/quality/performance-budget attestation','host':runs[0]['host'],'phases':{},'releaseMs':stats([d['closedPanelReleaseMs']for d in runs]),'beforeRssMiB':stats([d['before']['rssMiB']for d in runs]),'postReleaseRssMiB':stats([s['rssMiB']for d in runs for s in d['postReleaseSamples']])}
summary['beforeNativeRssMiB']=stats([p['rssMiB']for d in runs for p in d['before']['processes']if p['type']=='native-sidecar'])
summary['postReleaseNativeRssMiB']=stats([p['rssMiB']for d in runs for s in d['postReleaseSamples']for p in s['processes']if p['type']=='native-sidecar'])
assert all(not any(p['type']=='native-model-worker'for p in s['processes'])for d in runs for s in d['postReleaseSamples'])
for kind in ['cold-worker','warm-worker']:
 phases=[p for d in runs for p in d['phases']if p['kind']==kind];probes=[p for ph in phases for p in ph['statusProbes']];assert all(p['state']=='ready'for p in probes);fully=[p for p in probes if p['pendingAtEnd']];assert fully;summary['phases'][kind]={k:stats([p[k]for p in phases])for k in ['elapsedMs','observedRssPeakMiB','observedWorkerRssPeakMiB']};summary['phases'][kind].update(endpointCpuPercent=stats([p['endpointCpu']['cpuPercent']for p in phases]),unmatchedCpuEndpoints=sum(p['endpointCpu']['cpuCoverage']['unmatchedProcesses']for p in phases),counterRegressions=sum(p['endpointCpu']['cpuCoverage']['counterRegressions']for p in phases),statusProbes=len(probes),fullyPendingStatusProbes=len(fully),straddledStatusProbes=len(probes)-len(fully),fullyPendingStatusMs=stats([p['elapsedMs']for p in fully]),allStatusMs=stats([p['elapsedMs']for p in probes]))
(r/'metrics-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
pins=read('docs/evidence/complete-agent-architecture/visual-image-lifetime/analysis.json');models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models');assert all(sha(models/p)==h for p,h in pins['modelPins'].items());assert all(sha(p)==h for p,h in pins['runtimeSha256'].items());(r/'artifacts-after.json').write_text(json.dumps(dict(modelPins=pins['modelPins'],runtimeSha256=pins['runtimeSha256'],originalModelsMetadataRuntimesUnchanged=True,compiledUnchanged=True),indent=2)+'\n')
bad=read(r/'before-terminal-cleanup-and-clock/round-1/results.json');assert not bad['passed']and bad['cleanupError']=='Error: Embedded model release is unconfirmed'and bad['normalNativeExit']and bad['profileRemovedAfterExit']and not bad['remainingOwnedPids'];print(json.dumps(summary))
