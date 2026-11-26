from pathlib import Path
import json,hashlib,datetime
b=Path('openspec/changes/complete-agent-architecture');root=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
a=json.loads((root/'baseline-audit-before.json').read_text())
backups={'src/core/completion_schema.ts':'schema-before.ts','src/tests/completion_schema.test.ts':'schema-tests-before.ts'}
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
paths=['src/core/completion_schema.ts','src/tests/completion_schema.test.ts',str(b/'local-completion-quote-budget-contract.md')]
a['evidenceRegistry']['local-completion-quote-budget']={'kind':'current-contract-tests-and-native-fixtures','scope':'Local generated quote budget only; source/read/answer context and semantic parser unchanged. Real Qwen development comparison and known-corpus repetition do not establish answer grounding/overall quality. Tasks 5.3 and 5.4 partial.','paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
for x in a['items']:
 if any(t in ['5.3','5.4']for t in x['consolidatedTasks']):x['evidenceRefs'].append('local-completion-quote-budget')
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'anchors':len(a['activePath']),'counts':a['counts'],'acceptance':a['acceptance']}))
