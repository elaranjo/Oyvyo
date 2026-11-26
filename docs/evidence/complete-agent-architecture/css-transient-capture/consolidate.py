from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text())
note='css-transient-capture:2.6/4.7/9.2 parciais. Guarda de captura DOM/CSS invalida frame por mudança/adição/remoção de folha ou fonte durante janela armada,mesmo com CSS restaurado;sem API/monitor recusa,cancelamento remove listeners e mantém settlement anterior. Contraprova nativa anterior aceitou frame CSS privado com leituras/época DOM/escopo idênticos. Dezoito processos finais,2backends*3situações*3rodadas:12transientes rejeitados,6estáveis preservados. Quinze casos novos,13falhas e2controles anteriores. mediaQueryResultChanged isolado descartado como prova de mutação após CDP estável reprovar por avisos internos da própria captura;matriz/fonte/recibos preservados. Fonte CSS computada e pixels verificam fixture,sem OCR/modelo/chat/avaliador ou PNG persistido. Domínio fica habilitado na conexão;4listeners limpos. Janela antes/depois da guarda,animações/mídia/eventos ausentes,exportações e recursos globais continuam abertos. DoisJSalterados,86outros/Rustiguais.33/55,22abertas;20/30/13,not-attested;expectativa tipada pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## CSS transitório durante aquisição de imagem\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,p;a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=[str((r/'probe.cjs').relative_to(Path.cwd())),str(c/'css-transient-capture-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str((r/'run_probe.py').relative_to(Path.cwd()))]+[str(p.relative_to(Path.cwd()))for backend in ['native-provider','cdp']for p in sorted((r/backend).glob('*/results.json'))]+[str((r/'initial-counterexample/probe-1/results.json').relative_to(Path.cwd()))]
a['evidenceRegistry']['css-transient-capture']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}};a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'counts':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
