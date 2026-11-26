from pathlib import Path
import json,hashlib,re,datetime,subprocess
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'local-completion-quote-budget/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
backups={'src/scripts/verify_packaged_resources.cjs':'verifier-before.cjs','src/scripts/smoke_packaged_llama.cjs':'llama-smoke-before.cjs','src/ai/embedded_models.ts':'embedded-before.ts','src/tests/embedded_models.test.ts':'embedded-tests-before.ts','src/scripts/verify_local_model_preparation.cjs':'preparation-probe-before.cjs'}
for p,n in backups.items():
 expected=old['sourceSha256'][p]if p in old['sourceSha256']else hashlib.sha256(subprocess.check_output(['git','show','HEAD:'+p])).hexdigest()
 assert sha(r/n)==expected,p
for p,h in old['sourceSha256'].items():
 if(p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p not in backups:assert sha(p)==h,p
for p,n in [('dist/ai/embedded_models.js','embedded-before.js'),('dist/ui/bundle.js','ui-before.js'),('dist/ui/bundle.css','ui-before.css')]:assert sha(r/n)==old['compiledSha256'][p],p
for p,h in old['compiledSha256'].items():
 if p not in ['dist/ai/embedded_models.js','dist/ui/bundle.js','dist/ui/bundle.css']:assert sha(p)==h,p
assert sha(r/'baseline-audit-before.json')==old['sourceSha256'][str(b/'baseline-audit.json')]
assert sha(r/'tasks-before-closure.md')==old['sourceSha256'][str(b/'tasks.md')]
for f,n in [('design.md','design-before.md'),('implementation-evidence.md','implementation-evidence-before.md'),('traceability.md','traceability-before.md'),('runtime-contract-inventory.md','runtime-contract-inventory-before.md')]:assert sha(r/n)==old['sourceSha256'][str(b/f)]
assert read(r/'bundle-before.json')['inventory']==read(r/'bundle-after-failed-series.json')['inventory']
assert read(r/'bundle-fixed-before.json')['inventory']==read(r/'bundle-fixed-after.json')['inventory']
assert read(r/'candidate-difference.json')=={'changedFiles':['Contents/Info.plist','Contents/Resources/app.asar'],'sameNativeResources':True}
assert read(r/'package-receipt.json')['exitCode']==0 and read(r/'package-fixed-receipt.json')['exitCode']==0
assert all('arm64'in l for l in (r/'architecture.log').read_text().splitlines())
for name in ['resources','resources-fixed','default-path-control']:assert '27 files'in(r/(name+'.log')).read_text()
for name in ['llama-load','llama-load-fixed']:assert 'loaded successfully'in(r/(name+'.log')).read_text()
# Exact historical producers, including failed controls; don't refresh history.
versions={'development-1':'probe-before-manifest-seed.cjs','development-2':'probe-before-full-settings.cjs','development-3':'probe-main-timeout.cjs','component-development':'probe-before-streaming-hash.cjs','development-4':'probe-before-close-ack.cjs','development-5':'probe-baseline-series.cjs'}
for folder,producer in versions.items():
 d=read(r/folder/'results.json');assert d['scriptSha256']==sha(r/producer),(folder,producer)
 assert d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()
 if folder!='development-5':assert not d['passed']
assert read(r/'development-5/results.json')['passed']
baseline=read(r/'rounds-receipts.json');assert [x['exitCode']for x in baseline]==[0,0,1]and[x['passed']for x in baseline]==[True,True,False]
assert 'ModelRuntime::load_verified'in(r/'native-final-3/main-sidecar-sample.txt').read_text()
for i in [1,2,3]:
 d=read(r/f'native-final-{i}'/'results.json');assert d['scriptSha256']==sha(r/'probe-baseline-series.cjs')
 assert d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()
rows=read(r/'rounds-fixed-receipts.json');assert len(rows)==3
for row in rows:
 assert row['exitCode']==0 and row['passed']and row['mainExitCode']==0 and row['componentExitCode']==0 and row['temporaryRootRemoved']
 d=read(r/f"native-fixed-{row['round']}"/'results.json');assert d['passed']and d['actualMainBootstrap']and d['actualModelInference']and d['mainOwnedQwenInference']and d['visibleChat']and d['pathRestricted']and d['configuredProvider']=='embedded'and d['cachedVisualMetadata']['status']=='installed'
 assert d['scriptSha256']==sha('src/scripts/smoke_packaged_agent_runtime.cjs')and d['frozenResourcesAndSourceWeightsUnchanged']and not d.get('forcedAppCleanup')and not d['ownProcessesRemaining']and not Path(d['temporaryRoot']).exists()
 assert d['componentQwen']['ready']and .66<=d['showuiPoint']['x']<=.95 and .58<=d['showuiPoint']['y']<=.73
 assert abs(d['layaDecision']['answers']['status']['probabilities']['ready']-.8081)<.0002 and abs(d['layaDecision']['answers']['obstacle']['probabilities']['none']-.6471)<.0002
 assert d['unsigned']and not d['cleanOperatingSystem']and not d['signedInstalledArtifact']and not d['actualMainVisualTask']and d['acceptance']=='not-attested'
 assert not any(x in ['model_download','model_download_start']for x in d['operations'])
for p,h in read(r/'rounds-fixed-frozen-before.json').items():assert sha(p)==h,p
for p,h in read(r/'packaged-modules.json').items():assert sha(p)==h,p
assert len(read(r/'packaged-modules.json'))==80
assert not read(r/'final-process-observation.json')['matchingProcesses']
prep=read(r/'preparation-current/results.json');assert prep['passed']and prep['completed']and prep['panelReopen']['noMetadataOrLoadWithoutImage']and prep['unrelatedTaskPreserved']and prep['candidateSha256']==old['candidateSha256']and prep['embeddedSha256']==sha('dist/ai/embedded_models.js')and prep['scriptSha256']==sha('src/scripts/verify_local_model_preparation.cjs')
assert '49 passed'in(r/'embedded-tests.log').read_text()
log=(r/'typescript-final.log').read_text();assert re.search(r'Test Files\s+225 passed',log)and re.search(r'Tests\s+4293 passed',log)
assert '1 failed'in(r/'typescript-before-audit-path-fix.log').read_text()and 'ENOENT'in(r/'audit-path-error.log').read_text()
for f in ['build-final.log','lint-final.log','syntax.log','diff.log']:assert not(r/f).read_text().strip(),f
assert 'error TS'not in(r/'typecheck.log').read_text()and 'tsc --noEmit'in(r/'typecheck.log').read_text()
assert 'not-attested'in(r/'audit-final.log').read_text()and 'is valid'in(r/'openspec.log').read_text()
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
a=read(b/'baseline-audit.json');assert a['counts']=={'implemented':18,'partial':32,'unproved':13}
tasks=(b/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==32 and re.search(r'^- \[x\] 10\.2 ',tasks,re.M)and re.search(r'^- \[ \] 4\.7 ',tasks,re.M)
closure=read(r/'closure-review.json');assert closure['taskCompleted']and closure['progress']=={'completed':32,'total':55,'remaining':23}
new=['src/scripts/smoke_packaged_agent_runtime.cjs',str(b/'macos-packaged-agent-runtime-review.md'),str(b/'on-demand-visual-preparation-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'10.2 complete: native macOS package build/text/grounding/ONNX.4.7 partial: remove speculative ShowUI load on text panel open, retain real image demand/cancellation. No signed/clean-OS/all-target/general-quality release acceptance.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':closure['progress'],'completedThisIncrement':['10.2'],'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],'hardware':read(r/'hardware.json'),
'checks':{'typescript':{'passed':4293,'files':225,'fresh':True,'revisedModelLifecycleCases':2},'embeddedTests':49,'typecheck':'passed','buildTs':'passed','buildUi':'passed','buildPreload':'passed','lint':{'scope':'embedded models/tests and changed/new native probes','errors':0,'warnings':0},'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','nativeMacPackage':{'initialSeries':{'passed':2,'failed':1,'failurePreserved':True,'nativeMainThreadInLoadVerified':True},'fixedSeries':{'passed':3,'failed':0,'allMainAndComponentExit0':True,'cachedVisualInstalledBeforePanel':True,'actualMainTextQwenAndVisibleUi':True,'actualComponentShowuiAndLaya':True,'syntheticKnownImageAndLayaGolden':True,'sameWholeBundleAcrossRounds':True,'exactCompiledModulesAndNativeBinary':80,'allThreeFramesInspected':True,'temporaryProfilesRemoved':True,'noForcedCleanupOrRemainingCandidateProcesses':True},'nativePreparationCancellationRegression':'passed, real status/load and explicit reply barriers'},'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
'candidateSha256':old['candidateSha256'],'bundleInventorySha256':read(r/'bundle-fixed-after.json')['inventorySha256'],'bundlePaths':read(r/'paths-fixed.json'),'compiledSha256':{p:sha(p)for p in old['compiledSha256']},'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+list(backups)+new},
'limitations':['32/55,23open,18/32/13,124scenarios/63criteria,not-attested. Only10.2 closed;4.7 and quality/resource/distribution gates remain open.',
'Unsigned .app directory built on native Mac with installed weights/settings seeded in isolated profiles. Restricted PATH is not a clean OS or installer/upgrade/rollback/signature proof. The external Node controller is a test tool; ShowUI/Laya component owner is separate from main visual-task integration.',
'Qwen greeting/structured output, known ShowUI target and Laya golden prove runtime inference, not general semantic/visual/task autonomy or latency/resource acceptance. Earlier9/9Qwen quality failures and intervention counterexamples remain unresolved; none renewed as success.',
'Baseline package series failed in third round. Sample showed native serial actor in load_verified before text reasoning initialization; speculative installed-ShowUI panel warmup removed. Remaining serial actor/fairness and actual demanded heavy work are not claimed fixed. Two native resources trees identical; only asar/Info.plist differ.',
'Intermediate missing-manifest, invalid-partial-settings, timeout, component-env-scope, Browser.close transport and audit-path failures preserved. Streaming hash limits controller buffers; not exhaustive causal attribution of prior host timing. Exit0, not CDP close ACK, proves tested process termination.',
'Native Rust/build-resource bytes unchanged and previous571/9suite inherited, not rerun. Electron dependency was downloaded by builder; no model download/replacement, account/cloud, signing/publication or commit. User has no Windows/Linux hosts or authorized real multimodal evaluator; continue on Mac without substituting simulations.'],
'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'completed':v['completedThisIncrement'],'checks':v['checks']},indent=2))
