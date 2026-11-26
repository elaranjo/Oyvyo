from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');a=read(c/'baseline-audit.json');assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')];m=read(c/'acceptance-matrix.json');assert len(m['scenarios'])==129
note='typed-expectation-contract:adoção aprovada pelo usuário na mesmachange,Qwen0.5B mantido. Proposal/design/tasks e4deltas incorporam contrato privado;matriz129 preserva124IDs/groundtruths eadiciona5cenários semaceite,63origens/55tarefas mantidas. NúcleoRust defineproposta fechada,sujeito/predicado,políticaHost,refsprivadas ebindconsumível semalocarIDemcontextoobsoleto.16testes novos;1falha serdeDocumentunitária corrigida;614Rust/9ignorados passam. Clippy acusa faixa manual preexistente emnative_tool_observation.rs:84,não suprimida. Nãoadvertisecapacidade,nãointegraator/SDK/projeção/runtime/checkpoint;89compilados/release iguais.5.1continuaaberta;33/55,21/29/13,not-attested;vercontract/review/selo. Aprovação substituipendênciadodesenho,não provas semânticas reprovadas.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name
 if note not in p.read_text():p.write_text(p.read_text()+'\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 if sha(p)!=h:assert f['sourceSha256'].get(p)==h,p;a['sourceSnapshot'][p]=sha(p);changed.append(p)
newpaths=['crates/oyvyo-core/src/observable_expectation.rs',str(c/'typed-expectation-contract.md'),str(c/'typed-expectation-contract-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path']
 if p in changed:
  assert anchor['anchor']in Path(p).read_text().splitlines()[anchor['line']-1],p;anchor['sha256']=sha(p)
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert f['sourceSha256'].get(p)==h,p;e['sourceSha256'][p]=sha(p)
a['matrixSha256']=sha(c/'acceptance-matrix.json');a['evidenceRegistry']['planning-matrix']['scope']='129 cenários:nove specs,124groundtruths anteriores preservados e5tipados aprovados;63origens,sem aceite normativo concedido.'
for item in a['items']:
 coverage=next(x for x in m['sourceCoverage']if x['source']==item['source']);item['scenarioRefs']=coverage['scenarioRefs'];requirements=[]
 for id in item['scenarioRefs']:
  row=next(x for x in m['scenarios']if x['id']==id);req={'capability':row['capability'],'requirement':row['requirement']}
  if req not in requirements:requirements.append(req)
 item['requirements']=requirements
paths=newpaths+[p for p in f['sourceSha256']if p.startswith(('crates/','openspec/'))and not p.endswith('baseline-audit.json')]+[str(r/'matrix-extension.json')];a['evidenceRegistry']['typed-expectation-contract-foundation']={'kind':'current-core-contract-tests-no-runtime-integration','scope':note,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}};a['incrementNotes'].append(note);a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'counts':a['counts'],'scenarios':129,'taskCheckboxesUnchanged':True},indent=2)+'\n');print(len(a['sourceSnapshot']))
