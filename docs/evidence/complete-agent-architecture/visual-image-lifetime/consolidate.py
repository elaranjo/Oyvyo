from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap);assert all(read(r/f'round-{n}/results.json')['passed']for n in range(1,4))
note='visual-image-lifetime:4.7 parcial. Três hosts isolados com adaptadores compilados atuais: controles positivos V8 detectam prefixoBase64 público de1024caracteres; após cancelamento pré-metadados,aposentadoria,ShowUI real concluído/cancelado e unload,15snapshots não o detectam. Seis controles positivos,três inferências reais,três cancelamentos após processing,três workers encerrados antes do sidecar. Falhas iniciais de detector truncado/runtime e rodada com timer de limpeza preservadas. Heaps temporários removidos;modelos/manifests/runtimes/88compilados originais inalterados. Não prova fragmentos,memória nativa/GPU,zeroização,frames browser,sessão prolongada ou pixels/qualidade.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Referências transitórias de imagem no host\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_visual_image_lifetime.cjs',str(c/'visual-image-lifetime-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[str((r/name).relative_to(Path.cwd()))for name in ['analysis.json','processes.json']]+[str((r/f'round-{n}/results.json').relative_to(Path.cwd()))for n in range(1,4)]
a['evidenceRegistry']['visual-image-lifetime']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
