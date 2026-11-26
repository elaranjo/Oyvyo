from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap);assert all(read(r/f'candidate/round-{n}/results.json')['passed']for n in range(1,4))
note='showui-resource-regression-gate:10.8/11.2 parciais. Comparador numérico de dez dimensões SDK/ShowUI no mesmo Mac,limites p50/p95/max derivados de baseline selada por20%/3sigma/piso instrumental conservador e fixados antes da série. Loader vincula bytes,compilados,protocolo,host/modelos/runtimes;recusa dados incompletos/regressão/política alterada.34casos novos locais+1negativo de release;replay real explícito e mutação10x bloqueada como fixture. Três novos processos/nove inferências reais dentro dos limites,política inalterada;saída/perfis limpos. Série anterior com manifesto alterado durante segunda rodada foi reprovada/preservada e repetida. Heurística local provisória,não budget completo/UI/sessão prolongada/outrosalvos ou aceite de release. Nenhum produto/88compilados/pesos originais alterado.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Comparação numérica de recursos ShowUI\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/showui_resource_gate.cjs','src/tests/showui_resource_gate.test.ts',str(c/'showui-resource-regression-gate-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[str((r/name).relative_to(Path.cwd()))for name in ['policy.json','baseline-replay.json','injected-regression.json','candidate-comparison.json','processes.json']]
a['evidenceRegistry']['showui-resource-regression-gate']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
