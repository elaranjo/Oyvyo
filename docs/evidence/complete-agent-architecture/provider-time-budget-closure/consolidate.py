from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap)
note='provider-time-budget-closure:origem unify-agent-verification-and-recovery:5.6 implementada no contrato de chamada multimodal. Guarda e reparo visual usam deadline monotônico;16testes novos,15falhas anteriores. Processo Node antigo aceita3respostas vencidas com event loop bloqueado;3atuais recusam9 e preservam3controles. Nove processos SDK/nativo,3porprovider,com prazo/abort/drain/ping/reuso/shutdown;fixos usam binário de teste e roteamento/chave locais,sem modelo/conta. Fixture thread-local transferida explicitamente ao ator sob cfg(test),sem escopo recusa rede/credenciais;2testes Rust novos,598passam/9ignorados. Timeout de fixture anterior preservado,sem prova de destino exclusivamente local e excluído. Inventário ampliado88→89 para incluir helper antes omitido;2JSalterados,87outros/releaseRust recompilado idênticos. Tasks33/55,22abertas;origens21/29/13,not-attested. Recursos/captura global/qualidade/plataformas e decisão tipada permanecem;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;s=p.read_text()
 if name=='tasks.md':s=s.replace('é20 implementados/30 parciais/13 sem prova','é21 implementados/29 parciais/13 sem prova',1)
 if name=='traceability.md':
  lines=s.splitlines(True)
  for n,line in enumerate(lines):
   if line.startswith('| [unify-agent-verification-and-recovery:5.6]'):
    cells=line.split('|');assert cells[2].strip()=='partial';cells[2]=' implemented ';cells[5]=' provider-time-budget-closure: contrato de chamada comprovado nos três adaptadores; prazos, retry/parsing distintos, cancelamento e geração atual. Recursos globais de4.7 e julgamento real9.5 permanecem abertos. ';lines[n]='|'.join(cells)
  s=''.join(lines)
 p.write_text(s+'\n\n## Fechamento do contrato de chamada multimodal (origem 5.6)\n\n'+note+'\n')
p=c/'proposal.md';s=p.read_text().replace('20 origens implementadas, 30 parciais e 13 sem prova','21 origens implementadas, 29 parciais e 13 sem prova',1);p.write_text(s)
p=c/'design.md';s=p.read_text().replace('é20 origens implementadas,30 parciais e13 sem prova','é21 origens implementadas,29 parciais e13 sem prova',1);p.write_text(s+'\n\n### Contrato de chamada multimodal concluído na origem5.6\n\n'+note+'\n')
p=Path('src/tests/agent_baseline_audit.test.ts');s=p.read_text().replace('implemented: 20, partial: 30, unproved: 13','implemented: 21, partial: 29, unproved: 13',1);p.write_text(s)
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,p;a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=[str((r/'probe_clock.cjs').relative_to(Path.cwd())),str(c/'provider-time-budget-closure-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith(('src/','crates/'))]+[str((r/'run_probes.py').relative_to(Path.cwd()))]+[str(p.relative_to(Path.cwd()))for prefix in ['clock-','ollama-','anthropic-','gemini-']for p in sorted(r.glob(prefix+'*/results.json'))]
a['evidenceRegistry']['provider-time-budget-closure']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
item=next(i for i in a['items']if i['source']=='unify-agent-verification-and-recovery:5.6');assert item['assessment']=='partial';item.update(assessment='implemented',assessmentReason='Per-call visual transport contract completed by three-provider native/wire/SDK/runtime composition,monotonic budget/repair and current-generation rejection;see closure review.',missingProof=[],proofScope='Original criterion5.6 only:multimodal call contract,retry and parsing counters,cancellation/deadline/stale generation. Not all resources/lifecycle4.7 or real judgment9.5.',criterionProofKind='behavior',criterionProofRef='provider-time-budget-closure');item['evidenceRefs'].append('provider-time-budget-closure');a['counts']['implemented']+=1;a['counts']['partial']-=1;a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'counts':a['counts'],'completedOriginalCriterion':item['source'],'taskCheckboxesUnchanged':True},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
