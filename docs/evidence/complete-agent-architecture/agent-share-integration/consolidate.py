from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text())
receipts=json.loads((r/'native-processes.json').read_text());assert len(receipts)==9 and all(i['passed']and i['exitCode']==0 and i['rootRemovedAfterTerminalExit']for i in receipts);post=json.loads((r/'post-lint-process.json').read_text());assert post['passed']and post['exitCode']==0 and post['rootRemovedAfterTerminalExit']
note='agent-share-integration:8.2/2.6/9.3 parciais. share_page integra chat/runtime ao serviço macOS com URL sanitizada,documento/sinal/política host,aprovação Rust e native_share localizado. Fechamento do menu devolve unknown;sem destinatário/recibo,não confirma entrega. Lease bloqueia substituição até callback nativo. Três processos por fechamento/negativa/cancelamento usam menu macOS e Rust reais,modelos/consentimento/dispensa temporizada fixture;avaliação otimista sem witness é rejeitada. Um processo adicional valida o produtor após correção do registro de falha de PID. Sem envio/inferência real/inspeção visual/pacote;progresso33/55,22abertas,20/30/13 e not-attested preservados. Proposal/design sincronizam8.3 concluída no selo predecessor. Ver agent-share-integration-contract.md e selo próprio.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;s=p.read_text();s+='\n\n## Compartilhamento nativo governado — agent-share-integration\n\n'+note+'\n';p.write_text(s)
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);changed.append(p);a['sourceSnapshot'][p]=new
newpaths=['src/scripts/smoke_native_share_task_chat.cjs',str(c/'agent-share-integration-contract.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and anchor['sha256']==f['sourceSha256'][p];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str((r/f'{mode}-{n}'/'results.json').relative_to(Path.cwd()))for mode in ['closed','denied','cancel']for n in range(1,4)]+[str((r/'closed-post-lint/results.json').relative_to(Path.cwd()))]
a['evidenceRegistry']['agent-share-integration']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
