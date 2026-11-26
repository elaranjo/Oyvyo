from pathlib import Path
import json,hashlib,datetime
b=Path('openspec/changes/complete-agent-architecture');root=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
a=json.loads((root/'baseline-audit-before.json').read_text())
backups={'src/core/browser_task_runtime.ts':'runtime-before.ts','src/tests/browser_task_runtime.test.ts':'tests-before.ts','src/scripts/smoke_ordinary_completion_delivery.cjs':'producer-before.cjs'}
for x in a['activePath']:
 if x['path'] not in backups:continue
 old=(root/backups[x['path']]).read_text().splitlines();new=Path(x['path']).read_text().splitlines();anchor=x['anchor'];line=x['line']
 assert anchor in old[line-1],(x['path'],line,anchor)
 ordinal=sum(anchor in t for t in old[:line]);matches=[i+1 for i,t in enumerate(new)if anchor in t]
 if len(matches)!=sum(anchor in t for t in old):
  # The original expectation diagnostic now handles its optional finish value.
  if anchor=='expectationId: opaqueDiagnosticReference(decision.expectedOutcome!),':
   assert ordinal==1;x['anchor']='expectationId: decision.expectedOutcome === undefined ? undefined : opaqueDiagnosticReference(decision.expectedOutcome),';matches=[i+1 for i,t in enumerate(new)if x['anchor']in t];ordinal=1
  else:raise AssertionError((x['path'],anchor,len(matches)))
 x['line']=matches[ordinal-1];x['sha256']=sha(x['path'])
for p in a['sourceSnapshot']:a['sourceSnapshot'][p]=sha(p)
for v in a['evidenceRegistry'].values():
 for p in v['paths']:v['sourceSha256'][p]=sha(p)
paths=['src/core/browser_task_runtime.ts','src/tests/browser_task_runtime.test.ts','src/scripts/smoke_ordinary_completion_delivery.cjs',str(b/'completion-text-privacy-contract.md')]
a['evidenceRegistry']['completion-text-privacy']={'kind':'current-contract-tests-and-native-fixtures','scope':'Known protected completion free text minimized before Rust; unsafe success refused; public literal and closed controls preserved; optional finish diagnostic fixed. Native UI/Rust/SQLite/ACK with deliberate model/page fixtures; not semantic Qwen/visual/release acceptance. Tasks 2.6 and 5.4 partial.','paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
for x in a['items']:
 if any(t in ['2.6','5.4']for t in x['consolidatedTasks']):x['evidenceRefs'].append('completion-text-privacy')
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'anchors':len(a['activePath']),'counts':a['counts'],'acceptance':a['acceptance']}))
