from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap)
assert len(read(r/'processes.json'))==9 and all(i['passed'] and i['exitCode']==0 and not i['remainingOwnedPids'] for i in read(r/'processes.json'))
assert len(read(r/'combined-processes.json'))==3 and all(i['passed'] and i['exitCode']==0 for i in read(r/'combined-processes.json'))
dialog=Path('docs/evidence/complete-agent-architecture/native-dialog-current-candidate');assert read(dialog/'results.json')['passed'];assert read(dialog/'process.json')['temporaryRootRemovedAfterExit']
note='model-lifecycle-current-candidate:4.7 parcial. Reader de status Laya consulta snapshot publicado sem bloquear atrás de inferência e rejeita flags de autoridade; preparação/decisão/tarefa permanecem no ator. Cinco testes Rust novos;591passaram/9ignorados. Replay nativo antigo reproduz timeout;três processos combinados atuais validam 8/4 solicitações,32leases, cancelamento/liberação de workers e Laya residente;mais nove regressões atuais de inferência/carga/término Laya. Pesos originais preservados,Qwen0.5B apenas;amostras de recursos diagnósticas,sem orçamento de desempenho ou buffers integralmente comprovados.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.'
ui='native-dialog-current-candidate:8.2 parcial. Mac desbloqueado;CUA operou seletor real de PDF com dispatcher manual:PDF entregue/parseado,cancelamento sem captura,recarga real da origem com seletor aberto rejeitada sem novo PDF. Não houve escolha de destino após recarga. Primeira seleção de pasta incorreta preservada e arquivo próprio removido de Documentos para evidências. Processo normal,perfil removido após exit;sem prova de clipboard,chat completo,modelo,pacote ou outras plataformas.33/55,22abertas;20/30/13,not-attested;ver review e relatórios próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Ciclo de vida dos modelos e seletor nativo no Mac\n\n'+note+'\n\n'+ui+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_combined_model_queues.cjs','src/scripts/verify_native_pdf_dialog.cjs',str(c/'model-lifecycle-current-candidate-review.md'),str(c/'native-dialog-current-candidate-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256'] and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths[:1]+[newpaths[2]]+['crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/protocol.rs']+[str((r/f'combined-{n}'/'results.json').relative_to(Path.cwd()))for n in range(1,4)]+[str((r/f'{kind}-{n}'/'results.json').relative_to(Path.cwd()))for kind in ['inference','load','laya']for n in range(1,4)]
a['evidenceRegistry']['model-lifecycle-current-candidate']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
paths=[newpaths[1],newpaths[3],str(dialog/'results.json'),str(dialog/'process.json'),str(dialog/'cua-observations.json')]
a['evidenceRegistry']['native-dialog-current-candidate']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':ui,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'] += [note,ui];ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
