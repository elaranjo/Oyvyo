from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap)
receipts=read(r/'processes.json');assert len(receipts)==3 and all(i['passed']and i['exitCode']==0 and not i['remainingOwnedPids']and i['rootRemovedAfterTerminalExit']for i in receipts)
note='local-worker-error-privacy:2.6/4.7/9.2 parciais. Erro HTTP do worker local deixa de ecoar corpo/frase recebidos;apenas código numérico validado atravessa o diagnóstico. Status403 com200na frase e versões/códigos malformados não passam como sucesso. Três regressões falharam antes e passaram após correção;594testes Rust positivos/9ignorados,release recompilado,três processos SDK/Qwen/ShowUI reais de compatibilidade/cancelamento sem remanescentes. Ataques HTTP são peer loopback controlado;sem dados privados reais,qualidade de modelo ou pacote novo.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Privacidade do diagnóstico do worker local\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
review=str(c/'local-worker-error-privacy-review.md');assert review not in a['sourceSnapshot'];a['sourceSnapshot'][review]=sha(review)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=[review,'crates/oyvyo-agent-sidecar/src/model_runtime.rs']+[str((r/f'inference-{n}'/'results.json').relative_to(Path.cwd()))for n in range(1,4)]
a['evidenceRegistry']['local-worker-error-privacy']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':[review],'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
