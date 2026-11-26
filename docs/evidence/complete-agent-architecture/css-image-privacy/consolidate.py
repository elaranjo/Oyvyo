from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text())
note='css-image-privacy:2.6/9.2/9.3 parciais. Sanitizador direto bloqueia pixels quando CSS inspecionado contém padrão/valor privado conhecido; HMAC distingue alteração sem expor CSS e runtime reconhece imageBlocked como limitação de privacidade. Dez testes novos,8falhas anteriores. Dois processos anteriores confirmam API sem bloqueio e runtime já protegido pelo registro físico,sem vazamento atribuído ao chat. Nove processos atuais:seis privados com imagem retida e cancelamento fixture após primeira avaliação textual incerta;três controles públicos com clique/canvas/captura/SDK/Rust/HTTP e hashes originais. Planner/capacidade/consentimento/avaliação fixtures;sem OCR/modelo real/UIchat. Três falhas iniciais do instrumento preservadas com limpeza;não representam vazamento de produto. Não cobre CSS inacessível,codificações arbitrárias,mídia binária ou mutações posteriores. DoisJSalterados,86outros/Rustiguais.33/55,22abertas;20/30/13,not-attested;expectativa tipada pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Privacidade de imagens com conteúdo gerado por CSS\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,p;a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_css_image_privacy.cjs',str(c/'css-image-privacy-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str(p.relative_to(Path.cwd()))for phase in ['before','current']for p in sorted(r.glob(phase+'-*/results.json'))]
a['evidenceRegistry']['css-image-privacy']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}};a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'counts':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
