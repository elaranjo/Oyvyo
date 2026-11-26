from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');a=json.loads((r/'baseline-audit-before.json').read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
for p in ['src/scripts/runtime_staging_transaction.cjs','src/tests/runtime_staging_transaction.test.ts']:a['sourceSnapshot'][p]=sha(p)
for p in a['sourceSnapshot']:a['sourceSnapshot'][p]=sha(p)
for v in a['evidenceRegistry'].values():
 for p in v['paths']:v['sourceSha256'][p]=sha(p)
p='src/scripts/runtime_staging_transaction.cjs';anchor='async function withRuntimeStaging';a['activePath'].append({'stage':'Publicacao de runtime com lease e backup','path':p,'line':next(i+1 for i,l in enumerate(Path(p).read_text().splitlines())if anchor in l),'anchor':anchor,'sha256':sha(p),'finding':'Cooperative exclusive publisher prepares without deleting active runtime, restores on activation failure or retains backup/lease for recovery. Two renames, not gap-free/power-loss atomicity; no automatic stale recovery or native cross-platform acceptance.'})
paths=['src/scripts/runtime_staging_transaction.cjs','src/tests/runtime_staging_transaction.test.ts','src/scripts/stage_onnx_runtime.cjs','src/scripts/stage_vision_runtime.cjs',str(b/'runtime-staging-transaction-contract.md'),str((r/'cli-results.json').relative_to(Path.cwd()))]
a['evidenceRegistry']['runtime-staging-transaction']={'kind':'build-runtime-publication-tests','scope':'10.1 partial:12failure/ownership/process-contention cases; actualMac ONNX before/after controlled rename failure and4positive staging commands. Previous bytes preserved, active checkout resources unchanged. Not power-loss durability, continuous path availability, foreign native loader or release acceptance.32/55 unchanged.','paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
for x in a['items']:
 if any(t in ['10.1','11.2']for t in x['consolidatedTasks']):x['evidenceRefs'].append('runtime-staging-transaction')
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'anchors':len(a['activePath']),'counts':a['counts'],'acceptance':a['acceptance']}))
