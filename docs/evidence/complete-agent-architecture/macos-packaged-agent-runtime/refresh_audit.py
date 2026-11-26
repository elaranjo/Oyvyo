from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');a=json.loads((r/'baseline-audit-before.json').read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
backups={'src/scripts/verify_packaged_resources.cjs':'verifier-before.cjs','src/scripts/smoke_packaged_llama.cjs':'llama-smoke-before.cjs','src/ai/embedded_models.ts':'embedded-before.ts','src/tests/embedded_models.test.ts':'embedded-tests-before.ts','src/scripts/verify_local_model_preparation.cjs':'preparation-probe-before.cjs'}
for x in a['activePath']:
 if x['path'] not in backups:continue
 old=(r/backups[x['path']]).read_text().splitlines();new=Path(x['path']).read_text().splitlines();anchor=x['anchor'];line=x['line'];assert anchor in old[line-1],(x['path'],line,anchor)
 ordinal=sum(anchor in t for t in old[:line]);matches=[i+1 for i,t in enumerate(new)if anchor in t];assert len(matches)==sum(anchor in t for t in old),(x['path'],anchor)
 x['line']=matches[ordinal-1];x['sha256']=sha(x['path'])
 if x['stage']=='Aquecimento visual aposentado por dono':x['stage']='Preparacao visual por demanda e cancelamento por dono';x['finding']='Panel open does not start visual preparation; actual image calls retain cancellation and task ownership. Cached metadata cannot initiate a competing cold load.'
 if x['path']=='src/scripts/verify_local_model_preparation.cjs':x['finding']='Real SDK/artifact status and ShowUI load/unload with explicit barriers: cancelled metadata has no late load/image, cached panel reopening stays cold and preserves cheap routing, dispatched load waits for ACK, unrelated task survives. No browser/UI or quality claim.'
new='src/scripts/smoke_packaged_agent_runtime.cjs';anchor="report.mainChat=await evaluate";lines=Path(new).read_text().splitlines();a['activePath'].append({'stage':'Inferencia nativa no pacote macOS e owners separados','path':new,'line':next(i+1 for i,l in enumerate(lines)if anchor in l),'anchor':anchor,'sha256':sha(new),'finding':'Actual packaged main/preload/chat Qwen; separate component owner runs included ShowUI/ONNX. Exact artifact/SDK hashes, seeded installed model/settings, restricted PATH and no signed/clean OS/main-vision release claim.'})
a['sourceSnapshot'][new]=sha(new)
for p in a['sourceSnapshot']:a['sourceSnapshot'][p]=sha(p)
for v in a['evidenceRegistry'].values():
 for p in v['paths']:v['sourceSha256'][p]=sha(p)
paths=list(backups)+[new,str(b/'macos-packaged-agent-runtime-review.md'),str(b/'on-demand-visual-preparation-contract.md'),str((r/'closure-review.json').relative_to(Path.cwd())),str((r/'rounds-fixed-receipts.json').relative_to(Path.cwd())),str((r/'packaged-modules.json').relative_to(Path.cwd()))]
a['evidenceRegistry']['macos-packaged-agent-runtime']={'kind':'native-packaged-model-inference','scope':'Task10.2 package-native build/text/grounding/ONNX proof in3processes; 4.7 partial removes eager visual preparation on panel open. Main Qwen and separate component ShowUI/Laya owners, preinstalled model/settings fixtures, same immutable unsigned macOS artifact. No clean OS/signature/all-target/semantic-quality release acceptance.32/55,18/32/13,not-attested.','paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
for x in a['items']:
 if any(t in ['4.7','10.1','10.2']for t in x['consolidatedTasks']):x['evidenceRefs'].append('macos-packaged-agent-runtime')
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'anchors':len(a['activePath']),'counts':a['counts'],'acceptance':a['acceptance']}))
