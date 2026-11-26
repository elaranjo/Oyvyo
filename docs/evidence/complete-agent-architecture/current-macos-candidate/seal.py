from pathlib import Path
import json,hashlib,datetime,re
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
frozen=read(r/'frozen-before.json');prior=Path(frozen['previousValidation']);old=read(prior)
assert sha(prior)==frozen['previousValidationSha256']
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
changed=[str(b/f)for f in ['tasks.md','implementation-evidence.md','traceability.md','baseline-audit.json']]
for p,h in old['sourceSha256'].items():assert sha(r/'before'/p if p in changed else p)==h,p
assert read(r/'packaged-modules.json')==old['compiledSha256']and len(old['compiledSha256'])==81
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
assert read(r/'bundle-before.json')==read(r/'bundle-after.json')
receipts=read(r/'round-processes.json');assert len(receipts)==3
for n,row in enumerate(receipts,1):
 assert row['exitCode']==0 and row['passed']and row['mainExitCode']==0 and row['componentExitCode']==0 and row['temporaryRootRemoved']and not row['forcedAppCleanup']
 d=read(r/f'round-{n}/results.json');assert d['passed']and d['visibleChat']and d['mainOwnedQwenInference']and not d['ownProcessesRemaining']and d['frozenResourcesAndSourceWeightsUnchanged']and not Path(d['temporaryRoot']).exists()
assert read(r/'visual-review.json')['allThreeChatFramesObserved']
assert read(r/'audit.log')['classifications']==old['sourceClassifications']and read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert 'is valid'in(r/'openspec.log').read_text()and 'Packaged resources verified'in(r/'packaged-resources.log').read_text()and not(r/'diff.log').read_text().strip()
assert len(re.findall(r'^- \[x\]',(b/'tasks.md').read_text(),re.M))==32
sources=dict(old['sourceSha256']);sources.update({p:sha(p)for p in changed});contract=str(b/'current-macos-candidate-review.md');sources[contract]=sha(contract)
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,'scope':'Renew technical macOS10.2 proof for current81 compiled artifacts; no new task completed','previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':old['sourceClassifications'],'acceptance':'not-attested','modelDecision':old['modelDecision'],'candidateSha256':old['candidateSha256'],'compiledSha256':old['compiledSha256'],'sourceSha256':sources,'checks':{'packageBuildExitCode':0,'compiledArtifactsMatched':81,'bundleUnchanged':True,'nativePackageRounds':receipts,'screenshotsManuallyObservedByHostAgent':3,'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','typescript':{'passed':4364,'files':227,'fresh':False,'productSourcesUnchanged':True,'inheritedFrom':'assessment-invalidation-reasons/validation.json'},'rust':{'passed':580,'ignored':9,'fresh':False,'sourcesAndBinaryUnchanged':True}},'limitations':['Unsigneddevelopmentbundle,not cleanOS installation/signature/notarization/upgrade/rollback. No Windows/Linux or real multimodal evaluator.','Qwen greeting via main/chat and component goldens do not establish general semantic quality or main-owned visualtask.','Three fresh app/component processes andprofiles,not independentcoldOSboots. Seeded installed weights,no downloads or production model changes.','No CPU/RSS aggregate or long-session performance claim. Quality/security/distribution gates remain pending;32/55 andnot-attested retained.','Older80-artifact bundle receipts remain immutable historical proofs. No stage/commit/push/cloud/publish.'],'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'nativeRounds':len(receipts),'compiledArtifacts':81,'acceptance':'not-attested'}))
