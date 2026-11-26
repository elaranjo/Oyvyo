from pathlib import Path
import json,hashlib,math,os
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text());write=lambda p,v:Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for b in iter(lambda:s.read(1048576),b''):h.update(b)
 return h.hexdigest()
def stats(v):
 v=sorted(v);m=sum(v)/len(v)
 return dict(n=len(v),p50=v[math.ceil(.5*len(v))-1],p95=v[math.ceil(.95*len(v))-1],max=v[-1],min=v[0],mean=m,stddev=(sum((x-m)**2 for x in v)/len(v))**.5)
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());assert all(sha(p)==h for p,h in f['compiledSha256'].items())
runs=[read(r/f'round-{n}/results.json')for n in range(1,4)]
for d in runs:
 assert d['passed']and d['providerVerified']=='embedded'and d['frozenInputsUnchanged']and d['packageUnchanged'];assert all(sha(p)==h for p,h in d['frozenSha256'].items());assert d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()and not d['remainingObservedPids'];assert d['finalShutdown']['exitConfirmed']and not d['finalShutdown']['forced'];assert d['qwenWorkerGoneBeforeAppExit']and d['layaReadyAfterQwenRelease'];assert len(d['phases'])==3 and len({p['modelWorkerPid']for p in d['phases']})==1
 assert all(p['mainChatSuccess']and p['answerCharacters']>0 and p['freshTabConversation']for p in d['phases'])
summary={'method':'nearest-rank descriptive quantiles; n3 cold, n6 warm; OS cache/background apps uncontrolled; renderer/IPC round trips, not paint/input','releaseMs':stats([d['closedPanelReleaseMs']for d in runs]),'idle':{k:stats([p[k]for d in runs for p in d['idleRendererIpc']])for k in ['rendererMs','ipcMs']},'phases':{}}
for kind in ['cold-worker','warm-worker']:
 phases=[p for d in runs for p in d['phases']if p['kind']==kind];probes=[p for ph in phases for p in ph['rendererIpcProbes']];contained=[p for p in probes if p['pendingAtEnd']]
 summary['phases'][kind]={'elapsedMs':stats([p['elapsedMs']for p in phases]),'observedRssPeakMiB':stats([p['observedRssPeakMiB']for p in phases]),'endpointCpuPercent':stats([p['endpointCpu']['cpuPercent']for p in phases]),'unmatchedCpuEndpoints':sum(p['endpointCpu']['cpuCoverage']['unmatchedProcesses']for p in phases),'probeCount':len(probes),'straddledProbeCount':len(probes)-len(contained),'fullyPending':{k:stats([p[k]for p in contained])for k in ['rendererMs','ipcMs']},'allProbes':{k:stats([p[k]for p in probes])for k in ['rendererMs','ipcMs']}}
for n in range(1,4):
 for s in read(r/f'round-{n}/resource-samples.json'):
  assert math.isfinite(s['rssMiB'])and all(math.isfinite(p['rssMiB'])and math.isfinite(p['cpuSeconds'])for p in s['processes'])
write(r/'metrics-summary.json',summary)
v=read(r/'bundle-reference.json')
def inventory(p):return{str(q.relative_to(p)):{'link':os.readlink(q)}if q.is_symlink()else{'sha256':sha(q)}for q in sorted(p.rglob('*'))if q.is_file()or q.is_symlink()}
baseline=Path(f['previousValidation']).parent
assert inventory(Path(v['bundle']))==read(baseline/'bundle-after.json');assert inventory(Path(v['source']))==read(baseline/'source-bundle-after.json')
pins=read(baseline/'models-after.json');models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models');assert all(sha(models/p)==h for p,h in pins['modelPins'].items());assert all(sha(p)==h for p,h in pins['runtimeSha256'].items());write(r/'artifacts-after.json',dict(compiledUnchanged=True,bothBundlesUnchanged=True,**pins))
failed=read(r/'before-settings-seed-fix/round-1/results.json');assert not failed['passed']and not failed['phases']and failed['temporaryRootRemoved']and not failed['remainingObservedPids'];assert failed['finalShutdown']['exitConfirmed']and not failed['finalShutdown']['forced'];print(json.dumps(summary))
