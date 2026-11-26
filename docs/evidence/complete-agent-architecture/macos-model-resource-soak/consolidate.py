from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=read(r/'frozen-before.json');summary=read(r/'summary.json');assert summary['cycles']==12 and summary['elapsedSoakMs']>=1200000;assert read(r/'process.json')['exitCode']==0;ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap)
note='macos-model-resource-soak:4.7/10.8 parciais. Mesmo hostSDK/sidecar por20min,12ciclos reais Qwen0.5B/ShowUI/Laya,24chamadas visuais (18concluídas/6canceladas após processing),12JSONtextuais restritos. Workers ausentes,filas/controllers/leases/requests vazios e Laya golden utilizável após cada liberação;36amostraspós-liberação. Detector de medianas2-4vs10-12 com tolerânciasRSS128MiB/20% eheap/external32MiB/20%,fixadas antes,semGCforçado;dez fixtures recusam crescimento eprovas inválidas. Sem crescimento acima dessas tolerâncias,não ausência universal deleak;gaps observados/método preservados. Perfil removido após saída normal;88compilados/pesos/manifests/runtimes originais intactos. Não cobreUI/browser,carga variada,memória nativa/GPU integral ou outrosalvos.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;assert sha(p)==f['sourceSha256'][str(p)];p.write_text(p.read_text()+'\n\n## Sessão prolongada local dos modelos\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/resource_retention.cjs','src/scripts/soak_model_resources.cjs','src/tests/resource_retention.test.ts',str(c/'macos-model-resource-soak-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[str((r/name).relative_to(Path.cwd()))for name in ['configuration.json','summary.json','process.json','artifacts-after.json','run/results.json']];a['evidenceRegistry']['macos-model-resource-soak']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}};a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']))
