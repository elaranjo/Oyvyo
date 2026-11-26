from pathlib import Path
import json,hashlib,datetime,difflib
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=read(r/'frozen-before.json');a=read(c/'baseline-audit.json');assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')]
note='native-share-dispatch-guard:2.6/8.2/9.2 parciais. Share reconfere lease/sinal/witness físico síncrono antes de construtor,popup e publicação;sem await até despacho.6novos testes,4casos anteriores reprovados;81dirigidos. Componente antigo em Electron reproduz2menus obsoletos e1controle;3processos atuais recusam6aberturas e preservam3menus públicos reais,dispensados automaticamente sem destino/envio. Lease/origem instrumentados;dispatcher testado com troca de geração. Falhas de preparação preservadas;4processos finais terminados/perfis removidos sem handles.2JS alterados/87compilados incluindoRust idênticos. Sem chat/modelo/aceite de entrega;share do agente permanece indisponível.33/55,22abertas;21/29/13,not-attested;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;assert note not in p.read_text();p.write_text(p.read_text()+'\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 if sha(p)!=h:assert p in f['sourceSha256']and h==f['sourceSha256'][p],p;a['sourceSnapshot'][p]=sha(p);changed.append(p)
newpaths=[str(c/'native-share-dispatch-guard-review.md'),str(r/'probe_share.cjs'),str(r/'run_native.py')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];h=sha(p)
 if anchor['sha256']!=h:
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l]
  if len(oi)==len(ni):anchor['line']=ni[oi.index(anchor['line'])]
  else:
   idx=anchor['line']-1;block=next((b for b in difflib.SequenceMatcher(a=old,b=now,autojunk=False).get_matching_blocks()if b.a<=idx<b.a+b.size),None);assert block,(p,anchor['anchor']);anchor['line']=block.b+idx-block.a+1
  anchor['sha256']=h
for entry in a['evidenceRegistry'].values():
 for p,h in entry['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;entry['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str(r/'process-receipts.json')]+[str(r/m/'results.json')for m in ['before-native','current-1','current-2','current-3']]
a['evidenceRegistry']['native-share-dispatch-guard']={'kind':'current-contract-tests-and-native-fixtures','scope':note,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}};a['incrementNotes'].append(note);a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'counts':a['counts'],'completedThisIncrement':[]},indent=2)+'\n');print(len(a['sourceSnapshot']))
