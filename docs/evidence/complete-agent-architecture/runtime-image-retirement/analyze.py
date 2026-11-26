from pathlib import Path
import json,hashlib,difflib,subprocess
r=Path(__file__).resolve().parent;repo=Path.cwd();read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for b in iter(lambda:stream.read(1048576),b''):h.update(b)
 return h.hexdigest()
f=read(r/'frozen-before.json');prev=read(f['previousValidation'])
assert sha(f['previousValidation'])==f['previousValidationSha256']
assert all(sha(p)==h for p,h in prev['evidenceSha256'].items())
m=read(r/'current-candidate.json')['compiledSha256'];delta=['dist/core/browser_task_runtime.js','dist/main/chat.js','dist/core/browser_manager.js']
assert len(m)==88 and all(sha(p)==h for p,h in m.items())
assert [p for p,h in f['compiledSha256'].items()if m[p]!=h]==delta
assert all(sha(r/'before'/p)==f['compiledSha256'][p]for p in delta)
archives=[r/p/'verify_runtime_image_retirement.cjs'for p in ['pilot','before-live-source-guard','before-scope-check','cdp-instrument','before-first-success-control']]
def verify_frozen(values):
 for p,h in values.items():
  if Path(p).is_file()and sha(p)==h:continue
  relative=Path(p).relative_to(repo)if Path(p).is_absolute()and Path(p).is_relative_to(repo)else Path(p)
  choices=[r/'before'/relative]
  if Path(p).name=='verify_runtime_image_retirement.cjs':choices+=archives
  if Path(p).name=='current-candidate.json':choices+=[r/'before-scope-check/current-candidate.json',r/'before-chat-bridge/current-candidate.json']
  assert any(q.is_file()and sha(q)==h for q in choices),p
def gone_snapshots(snapshots):
 for snapshot in snapshots:
  file=Path(snapshot['path']);assert not file.exists()and not file.parent.parent.exists()
  assert len(snapshot['sha256'])==64 and snapshot['bytes']>0
expected={(mode,n)for mode in ['pair','after-only','grounding','cancel','invalidate']for n in range(1,4)};pids=set();images=0
for backend,receipt_file in [('cdp','native-processes.json'),('native-provider','native-provider-processes.json')]:
 receipts=read(r/receipt_file);assert {(row['mode'],row['round'])for row in receipts}==expected and len(receipts)==15
 for receipt in receipts:
  assert receipt['pid']not in pids;pids.add(receipt['pid'])
  assert receipt['exitCode']==0 and receipt['functionalPassed']and receipt['retirementPassed']and not receipt['remainingObservedPids']and receipt['temporaryParentRemovedAfterNativeExit']
  mode,n=receipt['mode'],receipt['round'];folder=r/('native-provider'if backend=='native-provider'else '')/f'{mode}-{n}';d=read(folder/'results.json');v=read(folder/'retirement.json')
  assert d['passed']and d['frozenInputsUnchanged']and d['actualChromiumPixels']and d['actualRuntimeSdkRustHttp']and not d['realModel']and not d['mainChatUi']
  verify_frozen(d['frozenSha256']);assert all(d['frozenSha256'][p]==h for p,h in m.items())
  assert len(d['physicalCommands'])==1 and not d['fixtureErrors']and len([x for x in d['received']if x['phase']=='effect'])==1
  assert d['runtimeResult']['success']==(mode not in ['cancel','invalidate'])
  assert v['passed']and v['positiveControlDetected']and v['allRetiredPrefixesAbsent']and not v['rawHeapsRetained']and not v['persistentMatchingFiles']and v['temporaryParentRemovedAfterNativeExit']
  assert {(i['name'],i['imageSha256'])for i in v['images']}=={(f"capture-{i['order']}.png",i['sha256'])for i in d['captures']}
  assert all(i['prefixCharacters']==1024 for i in v['images']);images+=len(v['images']);gone_snapshots(v['snapshots'])
  positive=next(s for s in v['snapshots']if s['name']=='caller-owned-positive');first=d.get('firstSuccessfulCapture',1);image=next(i for i in v['images']if i['name']==f'capture-{first}.png');assert positive['matchingStringsByPrefixSha256'][image['prefixSha256']]>0
  retired=[s for s in v['snapshots']if s['name']in ['after-task','after-teardown']];assert len(retired)==2 and all(count==0 for s in retired for count in s['matchingStringsByPrefixSha256'].values())
  if backend=='native-provider':
   assert d['captureBackend']=='native-provider'and d['nativeOwnedControl']and len(d['nativeProviderSha256'])==64
   control=next(s for s in v['snapshots']if s['name']=='native-buffer-owned-positive')['nativeWrappers'];assert control['liveImages']>0 and control['liveBuffers']>0
   assert all(s['nativeWrappers']['trackedImages']>0 and s['nativeWrappers']['trackedBuffers']>0 and s['nativeWrappers']['liveImages']==0 and s['nativeWrappers']['liveBuffers']==0 for s in retired)
   exit_info=read(folder/'exit-confirmed.json');assert exit_info['pid']==receipt['pid']and not exit_info['remainingObservedPids']and exit_info['exitCode']==0
# Bind the callback's exact bytes to the frozen compiled main, not a copy of its algorithm.
script="const fs=require('node:fs'),ts=require('typescript'),crypto=require('node:crypto'),assert=require('node:assert/strict');const src=fs.readFileSync('dist/main.js','utf8'),ast=ts.createSourceFile('main.js',src,ts.ScriptTarget.Latest,true),found=[];const visit=n=>{if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==='setScreenshotProvider')found.push(n.arguments[0].getText(ast));ts.forEachChild(n,visit);};visit(ast);assert.equal(found.length,1);process.stdout.write(crypto.createHash('sha256').update(found[0]).digest('hex'));"
callback=subprocess.check_output(['/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin/node','-e',script],text=True)
assert all(read(r/'native-provider'/f'{mode}-{n}/results.json')['nativeProviderSha256']==callback for mode,n in expected)
for group in ['pilot','before-live-source-guard','before-scope-check','before-chat-bridge']:
 for result in (r/group).rglob('results.json'):
  d=read(result);assert d['frozenInputsUnchanged'];verify_frozen(d['frozenSha256'])
 for result in (r/group).rglob('retirement.json'):gone_snapshots(read(result)['snapshots'])
bad=read(r/'before-live-source-guard/invalidate-1/results.json');assert not bad['passed']and bad['fixtureErrors']
assert read(r/'before-scope-check/invalidate-1/results.json')['passed']
bad=read(r/'before-first-success-control/native-provider/pair-1/results.json');assert bad['passed']and bad['frozenInputsUnchanged'];verify_frozen(bad['frozenSha256']);gone_snapshots(bad['heapSnapshots']);assert read(r/'before-first-success-control/cleanup.json')['temporaryParentRemoved']
assert '14 failed'in(r/'tests-before.log').read_text()and '15 passed'in(r/'tests-after-final.log').read_text()
diff=''
for p,h in f['sourceSha256'].items():
 if p.startswith('src/')and sha(p)!=h:diff+=''.join(difflib.unified_diff((r/'before'/p).read_text().splitlines(True),Path(p).read_text().splitlines(True),fromfile='before/'+p,tofile=p))
(r/'increment.diff').write_text(diff)
summary={'newTests':15,'priorTargetedFailures':14,'currentElectronProcesses':30,'modesPerBackend':5,'independentRunsPerMode':3,'capturedImages':images,'base64PositiveControls':30,'retiredSnapshotsWithoutPrefixes':60,'nativeWrapperPositiveControls':15,'nativeRetiredSnapshotsWithoutTrackedWrappers':30,'rawHeapsRetained':False,'compiledDelta':delta,'scope':'partial4.7/7.1/9.2; controlled semantic/capability/grounding/consent,actual capture/runtime/SDK/Rust/HTTP,not real model/quality/performance/release'}
(r/'summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary))
