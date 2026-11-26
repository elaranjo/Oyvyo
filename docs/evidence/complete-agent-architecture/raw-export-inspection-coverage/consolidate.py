from pathlib import Path
import hashlib,json,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text());receipts=json.loads((r/'native-processes.json').read_text());assert len(receipts)==4 and all(i['passed']and i['exitCode']==0 and i['rootRemovedAfterTerminalExit']for i in receipts)
note='raw-export-inspection-coverage:2.6/8.2/9.2 parciais. PDF/página bruta exigem veredicto privado do host sobre cobertura do leitor antes da seleção,sem metadados ausentes/truncamento/frames inacessíveis/roots adicionais/shadow/virtualização possível e sem perda de privacidade. Booleano WeakMap não expõe novos valores nem pode ser promovido por metadados mutáveis;trechos/campos selecionados não confundidos com fonte não inspecionada. URLcopy/share mantêm escopo próprio. Onze falhas antes,21novos testes/483dirigidos. Chromium/PDF/pdftotext reais reproduzem três segredos sintéticos não vistos no contexto em artefatos antigos;três rodadas atuais bloqueiam nove capturas incompletas e preservam três PDFs públicos/12URLs públicas. Picker/modelo/chat não executados;inspeção universal deHTMLoculto/recursos/printCSS ainda aberta. UmJScompilado alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;s=p.read_text();s+='\n\n## Cobertura de leitura para exportações brutas\n\n'+note+'\n';p.write_text(s)
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_raw_export_coverage.cjs',str(c/'raw-export-inspection-coverage-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str((r/f'{mode}-{n}'/'results.json').relative_to(Path.cwd()))for mode,n in [('before',1),('current',1),('current',2),('current',3)]]
a['evidenceRegistry']['raw-export-inspection-coverage']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
