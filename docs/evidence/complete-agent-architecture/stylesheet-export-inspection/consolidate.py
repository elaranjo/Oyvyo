from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text())
note='stylesheet-export-inspection:2.6/8.2/9.2 parciais. Folhas carregadas/adotadas/importadas e CSSOM legíveis entram na inspeção host transitória, sem fetch; cobertura incompleta/ilegível/pendente/excessiva recusa PDF/página bruta, URLs com política própria. Orçamento combinado markup+CSS480000UTF16/4096regras de folha; agrupamentos serializam filhos, sem limite integral de alocação CSSOM. Processo anterior exportou quatro credenciais sintéticas só em CSS; três processos atuais bloquearam12casos e preservaram3PDFs públicos. Dez testes novos,9falhas anteriores; escape do script isolado corrigido antes dos ensaios atuais e falha preservada. Não cobre bytes de imagens/fontes/vídeos,transformações arbitrárias,recursos posteriores ou mutação CSSOM entre leitura e captura. DoisJSalterados,86outros/Rustiguais.33/55,22abertas;20/30/13,not-attested;expectativa tipada pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Inspeção de CSS antes da exportação bruta\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,p;a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_stylesheet_export_inspection.cjs',str(c/'stylesheet-export-inspection-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str(r/f'{mode}-{n}'/'results.json')for mode,count in [('before',1),('current',3)]for n in range(1,count+1)]
a['evidenceRegistry']['stylesheet-export-inspection']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}};a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'counts':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
