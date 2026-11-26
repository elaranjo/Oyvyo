from pathlib import Path
import json,hashlib,datetime,os
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
prior=r.parent/'candidate-evidence-assembly/validation.json';prev=read(prior);assert all(sha(p)==h for p,h in prev['evidenceSha256'].items());assert all(sha(p)==h for p,h in prev['compiledSha256'].items());assert all(sha(p)==h for p,h in prev['sourceSha256'].items())
trials=[]
for mode in ['cua-intervention','cua-held-key','cua-held-mouse']:
 v=read(r/mode/'results.json');u=read(r/mode/'cua-ui-receipt.json');ready=read(r/mode/'ready-for-cua.json')
 for k in ['passed','cleanShutdown','frozenInputsUnchanged','sameTaskAutomaticResume','budgetNeverReset','durableRendererDelivery','userResolvedGoalWithoutAgentAction']:assert v[k],(mode,k)
 try:os.kill(ready['pid'],0)
 except ProcessLookupError:pass
 else:raise AssertionError(('native PID still exists',ready['pid']))
 assert not Path(v['temporaryRoot']).exists()and v['physicalEffects']==1 and v['presses']==['open']and v['effectControls']==['open'];assert all(sha(p)==h for p,h in v['frozenSha256'].items());assert not v['modelInference']and not v['packagedApp']and not v['manualOsUser'];assert u['stopRemoved']and u['instructionRestored']and u['pageReceiptObserved']=='PUBLIC_ACTIVITY_RECEIPT'
 if mode!='cua-intervention':
  o=read(r/mode/'cua-hold-observed.json');assert o['heldAtLeastMs']>=1250 and o['activity']['isInteracting'];assert v['heldDurationMs']>=1200 and v['noPlanningDuringHeldInput']and not v['planningBeforeReleasedQuiet'];assert read(r/mode/'hold-verified.json')['phase']=='released-no-stale-planning'
 trials.append({'mode':mode,'passed':True,'producerExitCode':0,'nativePid':ready['pid'],'pidAbsent':True,'temporaryRootRemoved':True,'heldDurationMs':v.get('heldDurationMs'),'sameTaskAutomaticResume':True,'budgetNeverReset':True,'agentActionsUsed':v['after']['payload']['state']['budget']['action_used'],'physicalEffectsFromCua':1,'uiDeliveryObserved':True})
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'previousValidation':str(prior),'previousValidationSha256':sha(prior),'previousEvidenceImmutable':True,'scope':'Three native CUA input modes on current development candidate;partial7.1/8.3/9.3','progress':prev['progress'],'completedThisIncrement':[],'sourceClassifications':prev['sourceClassifications'],'acceptance':'not-attested','compiledSha256':prev['compiledSha256'],'compiledDelta':[],'sourceSha256':prev['sourceSha256'],'trials':trials,'fixturePlannerAssessorsConsentFocus':True,'nativeCuaAutomation':True,'manualHumanInput':False,'modelInference':False,'packagedOrSigned':False,'limitations':['One process per mode,not three full-matrix rounds;current native input evidence only.','Historical lock/unlock cause unresolved;initial coordinate noWindowsAvailable recovered by reacquiring existing app and using native AX inputs.','No actual model inference,semantic quality,multimodal provider,Windows/Linux or installed/signed acceptance.']}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'};assert not(r/'validation.json').exists();(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'nativeModes':3,'holdsMs':[t['heldDurationMs']for t in trials],'progress':v['progress']}))
