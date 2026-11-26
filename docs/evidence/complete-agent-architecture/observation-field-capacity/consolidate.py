from pathlib import Path
import hashlib,json,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text());receipts=json.loads((r/'native-processes.json').read_text());assert len(receipts)==4 and all(i['passed']and i['exitCode']==0 and i['rootRemovedAfterTerminalExit']for i in receipts)
note='observation-field-capacity:2.6/4.7/9.2 parciais. Leitor bruto limita4096campos/65536unidadesUTF16porregistro/131072agregadas,contando metadados e compartilhando orçamento entre roots;excesso recusa observação inteira,sem prefixo autorizador. Cinco falhas VM anteriores,três controles de fronteira;dez casos dirigidos atuais incluindo dois de runtime sem admissão/ação/aprovação/captura. Chromium isolado antigo aceita cinco excessos;três processos finais recusam15excessos e preservam9fronteiras. Falhas de setup/spy e canal de erro Electron preservadas;wrapper observa erro exato sem reescrever leitor,perfis removidos após término. Não limitaDOM/NodeList/travessia/getters/memória total nem prova qualidade/modelos/chat. UmJSruntime alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;s=p.read_text();s+='\n\n## Capacidade da leitura bruta de campos\n\n'+note+'\n';p.write_text(s)
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_observation_field_capacity.cjs','src/tests/task_observation_capacity.test.ts',str(c/'observation-field-capacity-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str((r/f'{mode}-{n}'/'results.json').relative_to(Path.cwd()))for mode,n in [('before',1),('current',1),('current',2),('current',3)]]
a['evidenceRegistry']['observation-field-capacity']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
