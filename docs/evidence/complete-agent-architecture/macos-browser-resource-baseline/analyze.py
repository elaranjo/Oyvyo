from pathlib import Path
import json,hashlib,subprocess,math,statistics,os
r=Path(__file__).resolve().parent;read=lambda p:json.loads(Path(p).read_text());write=lambda p,v:Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');v=read(r/'paths.json');bundle=Path(v['bundle'])
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as s:
  for chunk in iter(lambda:s.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
def inventory(p):
 return {str(f.relative_to(p)):{'link':os.readlink(f)}if f.is_symlink()else{'sha256':sha(f)}for f in sorted(p.rglob('*'))if f.is_file()or f.is_symlink()}
assert read(r/'benchmark-process.json')['exitCode']==0;assert all(sha(p)==h for p,h in read(r/'producer-frozen.json').items());report=read(r/'benchmark.json');raw=read(r/'benchmark.json.progress.json')['runs'];assert len(raw)==9
assert report['packagedAsarSha256']==sha(bundle/'Contents/Resources/app.asar');assert report['packagedExecutableSha256']==sha(bundle/'Contents/MacOS/Oyvyo')
assert all(run['modelsSeeded']and run['layaReadyMs']>=run['startupMs']and run['temporaryProfileRemovedAfterExit']and run['shutdown']['exitConfirmed']and not run['shutdown']['forced']and run['shutdown']['observedProcessesExited']>0 for run in raw)
coverage=[]
for run in raw:
 for sample in run['idleResourceSamples']+[run['postCloseResources']]:
  assert sample['cpuSampleSeconds']['osSeconds']>0 and sample['cpuSampleSeconds']['chromiumSeconds']>0;assert sample['rssMbByProcessType']['native-sidecar']>0;coverage.append(sample['cpuCoverage'])
def summary(values):
 values=sorted(values);mean=sum(values)/len(values)
 return {'samples':len(values),'p50':values[math.ceil(.5*len(values))-1],'p95':values[math.ceil(.95*len(values))-1],'mean':mean,'stddev':(sum((v-mean)**2 for v in values)/len(values))**.5,'min':values[0],'max':values[-1]}
metrics=[]
for item in report['scenarios']:
 runs=[run for run in raw if run['targetCount']==item['tabs']];assert len(runs)==3;resources=[s for run in runs for s in run['idleResourceSamples']]
 for key,values in [('startupMs',[run['startupMs']for run in runs]),('rssMb',[s['rssMb']for s in resources]),('cpuPercent',[s['cpuPercent']for s in resources])]+[(key,[n for run in runs for n in run['timings'][key]])for key in ['tabOpenMs','tabSwitchMs','tabCloseMs']]:
  actual=summary(values)
  for field,value in actual.items():assert math.isclose(item[key][field],value,rel_tol=1e-9,abs_tol=1e-9),(item['tabs'],key,field)
 metrics.append({'tabs':item['tabs'],'startupMs':item['startupMs'],'layaReadyMs':summary([run['layaReadyMs']for run in runs]),'openMs':item['tabOpenMs'],'switchMs':item['tabSwitchMs'],'closeMs':item['tabCloseMs'],'rssMiB':item['rssMb'],'cpuPercentOfOneCore':item['cpuPercent'],'postCloseRssMiB':item['afterClosingTabs']['rssMb'],'nativeSidecarRssMiB':item['processProfiles']['rssMbByProcessType']['native-sidecar']})
write(r/'metrics-summary.json',{'metrics':metrics,'cpuCoverage':{'samples':len(coverage),'unmatchedEndpointProcesses':sum(c['unmatchedProcesses']for c in coverage),'counterRegressions':sum(c['counterRegressions']for c in coverage),'chromiumCounterUses':sum(c['chromiumCounters']for c in coverage),'osCounterUses':sum(c['osCounters']for c in coverage)},'method':'nearest-rank p50/p95; population descriptive stddev; p95 startup with n3 equals sample maximum; operation round trips, not physical input or paint'})
write(r/'bundle-after.json',inventory(bundle));assert read(r/'bundle-before.json')==read(r/'bundle-after.json');assert read(r/'source-bundle-before.json')==inventory(Path(v['source']))
assert all(sha(p)==h for p,h in read(r/'frozen-before.json')['compiledSha256'].items())
models=Path('/Users/ernanelaranjo/Library/Application Support/oyvyo/models');pins=read('docs/evidence/complete-agent-architecture/independent-expectation-review/artifacts-after.json');assert all(sha(models/p)==h for p,h in pins['modelPins'].items());assert all(sha(p)==h for p,h in pins['runtimeSha256'].items());write(r/'models-after.json',{'allOriginalModelWeightsMetadataAndRuntimesUnchanged':True,'modelPins':pins['modelPins'],'runtimeSha256':pins['runtimeSha256']})
processes=subprocess.check_output(['ps','-axo','command='],text=True).splitlines();assert not any(str(bundle)in line for line in processes);write(r/'cleanup-review.json',{'appProcesses':9,'forcedAppShutdowns':0,'allObservedDescendantsExitedBeforeProfileRemoval':True,'allProfileRemovalReceiptsTrue':True,'matchingBundleProcesses':[]})
write(r/'environment.json',{'node':subprocess.check_output(['/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin/node','--version'],text=True).strip(),'operatingSystem':report['operatingSystem'],'cpuModel':report['cpuModel'],'cpuLogicalCores':report['cpuLogicalCores'],'memoryTotalMiB':report['memoryTotalMb'],'browserBuild':report['browserBuild'],'backgroundAppsUncontrolled':True,'screenPaintOrPhysicalInputVerified':False})
review=Path('openspec/changes/complete-agent-architecture/macos-browser-resource-baseline-review.md');text='\n\n## Números observados neste Mac\n\nTrês processos por configuração; RSS em MiB (as chaves históricas usam `rssMb`). Valores p50 / p95.\n\n| Abas | Startup (ms) | Abrir (ms) | Alternar (ms) | Fechar (ms) | RSS ociosa (MiB) | CPU (% de um core) |\n| --- | --- | --- | --- | --- | --- | --- |\n'
for row in metrics:
 pair=lambda key:f"{row[key]['p50']:.1f} / {row[key]['p95']:.1f}"
 text+=f"| {row['tabs']} | {pair('startupMs')} | {pair('openMs')} | {pair('switchMs')} | {pair('closeMs')} | {pair('rssMiB')} | {pair('cpuPercentOfOneCore')} |\n"
text+='\nOs dados brutos e o resumo JSON incluem dispersão, intervalos de CPU por fonte, RSS do sidecar, tempo até Laya pronto e recursos após fechar as abas. Esses números não são budgets de release nem prova de carga real de agente.\n';review.write_text(review.read_text()+text);print(json.dumps({'acceptedBrowserRuns':9,'metrics':metrics,'cpuCoverage':read(r/'metrics-summary.json')['cpuCoverage']}))
