from pathlib import Path
import hashlib,json,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text());receipts=json.loads((r/'native-processes.json').read_text())+json.loads((r/'native-provider-processes.json').read_text());assert len(receipts)==30 and all(i['functionalPassed']and i['retirementPassed']and i['exitCode']==0 and i['temporaryParentRemovedAfterNativeExit']for i in receipts)
note='runtime-image-retirement:4.7/7.1/9.2 parciais. Fonte física consultada sem reconectar/autorizar input;guarda ausente/falsa/comerro recusa observação e revisão de escopo invalida avaliação/tentativa antiga,com exceção do permit terminal deliberadamente sem página. Quinze regressões dirigidas novas,14falhas anteriores. Trinta processos atuais Chromium/runtime/SDK/Rust/HTTP,5modos*3emCDPe3nocallbackcapturePage do main extraído sem reescrita;modelos/capacidade/grounding/consentimento fixtures. Trinta controles Base64positivos e60snapshots posteriores sem prefixos1024;15controles NativeImage/Buffer vivos e wrappers ausentes após tarefa/teardown. Perfis/diagnóstico sem PNGexato/prefixo;heaps/PNGtemporários removidos apósexitobservado. Piloto/matriz inicial/invalidação pré-guarda econtrole faltante apósUnknownVizError preservados;caso comproviderdeabas do main já passava antes,não se atribui repetição ao App completo. DoisJSalterados,86outros/Rustiguais;provas anteriores históricas. Não provaGPU/zeroização/codificações arbitrárias/todosperfis/providers/plataformas/modeloreal/UIchat/distribuição.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;s=p.read_text();s+='\n\n## Aposentadoria de imagens no runtime e fonte física\n\n'+note+'\n';p.write_text(s)
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/verify_runtime_image_retirement.cjs',str(c/'runtime-image-retirement-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str((r/base/f'{mode}-{n}'/'retirement.json').relative_to(Path.cwd()))for base in ['', 'native-provider']for mode in ['pair','after-only','grounding','cancel','invalidate']for n in range(1,4)]
a['evidenceRegistry']['runtime-image-retirement']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
