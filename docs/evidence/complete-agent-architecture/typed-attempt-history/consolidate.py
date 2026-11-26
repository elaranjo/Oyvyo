from pathlib import Path
import hashlib,json,datetime,difflib
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');a=read(c/'baseline-audit.json');assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')]
note='typed-attempt-history:5.1 parcial. Ledger registra resumo e hash do predicado e resultado nativo apenas após avaliação independente aceita; histórico serializado não recria binding ou autorização e não contém literais/URLs/identidades brutas. Checkpoint/restauração e rejeição de campos/resultados forjados verificados em fixtures; ator confirma ausência de mutação em avaliação rejeitada. Literais e referências não são recuperáveis por hash; reconciliação tipada e reentrada privada, repetição, SDK/runtime, qualidade real e ativação permanecem pendentes.33/55,21/29/13,129/63,not-attested.'

for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 if sha(p)!=h:assert f['sourceSha256'].get(p)==h,p;a['sourceSnapshot'][p]=sha(p);changed.append(p)
newpaths=['crates/oyvyo-agent-sidecar/src/typed_attempt_history.rs',str(c/'typed-attempt-history-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];h=sha(p)
 if h!=anchor['sha256']:
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=h
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('crates/')];a['evidenceRegistry']['typed-attempt-history']={'kind':'sanitized-typed-history-and-recovery-fixtures-no-public-activation','scope':note,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}};a['incrementNotes'].append(note);a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'counts':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']))
