from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap);assert all(read(r/f'round-{n}/results.json')['passed']for n in range(1,4))
note='macos-showui-resource-baseline:4.7/10.7/10.8 parciais. Três hostsSDK/EmbeddedModels/sidecar/ShowUI/Laya reais com perfis clonados,nove chamadas PNG público (3worker ausente/6mesmoPID),amostras RSS/CPU200ms e statusduranteinferência. ShowUI ausente ao abrir painel e worker removido ao fechar;Laya golden restrito antes/depois,saída normal/perfis removidos. Latência marca settlement real;tentativa de limpeza após sidecar/clockmonitor reprovada e preservada. CPUfria parcial por novoPID;RSS nãoéexclusiva/picoabsoluto;probesSDK nãoUI. Pesos/manifests/runtimes/88compilados inalterados. Sem qualidade/pixels/browser completo,sessãoprolongada,outrosalvos ou budgets de release.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Recursos do ShowUI real no Mac\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/benchmark_showui_resources.cjs',str(c/'macos-showui-resource-baseline-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[str((r/name).relative_to(Path.cwd()))for name in ['metrics-summary.json','artifacts-after.json','processes.json']]+[str((r/f'round-{n}/results.json').relative_to(Path.cwd()))for n in range(1,4)]
a['evidenceRegistry']['macos-showui-resource-baseline']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
