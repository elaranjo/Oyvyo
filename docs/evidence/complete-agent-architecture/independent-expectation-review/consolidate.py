from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap)
assert read(r/'restoration.json')['sourceAndCompiledBaselineRestoredExactly']
note='independent-expectation-review:5.1 aberta. Revisão semântica independente implementada/experimentada com vínculo por hash,orçamento durável e guarda antes da admissão;601testes Rust/10ignorados e três processos SDK/ator com julgamentos fixture passaram. Três variantes Qwen0.5B reais,18casos por variante, reprovaram nove julgamentos cada:duas recusaram positivos;binária admitiu negativos. Candidatos/fontes/binários preservados;produto e88sujeitos compilados anteriores restaurados exatamente;suíte atual596/9. Rascunho de expectativa observável tipada preparado para decisão antes de alterar contrato privado;desenho aprovado não substituído.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/proposta/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Qualificação da revisão independente de expectativa\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
review=str(c/'independent-expectation-review-review.md');assert review not in a['sourceSnapshot'];a['sourceSnapshot'][review]=sha(review)
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=[review,str((r/'typed-expectation-proposal.md').relative_to(Path.cwd())),str((r/'restoration.json').relative_to(Path.cwd())),str((r/'semantic-development-cases.json').relative_to(Path.cwd()))]+[str((r/f'expectation-{n}'/'results.json').relative_to(Path.cwd()))for n in range(1,4)]
a['evidenceRegistry']['independent-expectation-review']={'kind':'experimental-qualification-rejected','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':[review],'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
