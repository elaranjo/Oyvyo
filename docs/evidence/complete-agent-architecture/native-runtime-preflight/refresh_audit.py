from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');a=json.loads((r/'baseline-audit-before.json').read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
for p in ['src/scripts/runtime_binary_preflight.cjs','src/tests/runtime_binary_preflight.test.ts']:a['sourceSnapshot'][p]=sha(p)
for p in a['sourceSnapshot']:a['sourceSnapshot'][p]=sha(p)
for v in a['evidenceRegistry'].values():
 for p in v['paths']:v['sourceSha256'][p]=sha(p)
p='src/scripts/runtime_binary_preflight.cjs';anchor='function assertRuntimeArchitecture';a['activePath'].append({'stage':'Preflight de ABI e importacoes C++ estaticas','path':p,'line':next(i+1 for i,l in enumerate(Path(p).read_text().splitlines())if anchor in l),'anchor':anchor,'sha256':sha(p),'finding':'Bounded Mach-O/ELF/PE inspection rejects wrong target and missing direct Microsoft C++ DLLs. Does not execute foreign binaries or prove loader/transitive/delay-load/licensing/native acceptance.'})
paths=['src/scripts/runtime_binary_preflight.cjs','src/tests/runtime_binary_preflight.test.ts','src/scripts/verify_packaged_resources.cjs','src/scripts/stage_onnx_runtime.cjs','src/scripts/stage_vision_runtime.cjs',str(b/'native-runtime-preflight-contract.md')]+[str((r/n).relative_to(Path.cwd()))for n in ['inspection-final.json','staging-receipts-final.json','integration.json']]
a['evidenceRegistry']['native-runtime-preflight']={'kind':'cross-target-static-artifact-inspection','scope':'10.1/11.2 partial: actual pinned artifacts staged separately for3targets,92binary headers checked on Mac; direct C++ dependencies absent inWindows. Negative package uses a synthetic sidecar header and actual runtime assets; same actual Mac bundle passes. No foreign/native-install/license/loader or release acceptance.32/55 unchanged.','paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
for x in a['items']:
 if any(t in ['10.1','11.2']for t in x['consolidatedTasks']):x['evidenceRefs'].append('native-runtime-preflight')
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'anchors':len(a['activePath']),'counts':a['counts'],'acceptance':a['acceptance']}))
