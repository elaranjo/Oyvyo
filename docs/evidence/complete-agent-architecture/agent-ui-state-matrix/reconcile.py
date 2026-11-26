from pathlib import Path
import json,hashlib,datetime,collections
root=Path.cwd();r=Path('docs/evidence/complete-agent-architecture/agent-ui-state-matrix');c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());a=json.loads((c/'baseline-audit.json').read_text())
assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')]
assert len(json.loads((r/'real-processes.json').read_text()))==6
for label in ['ui-en','ui-pt-BR','help-checkpoint']+[f'{m}-{n}'for m in ['budget','cancel']for n in range(1,4)]:
 d=json.loads((r/label/'results.json').read_text());assert d['passed']and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists();assert all(sha(p)==h for p,h in d['frozenSha256'].items())
p=c/'tasks.md';s=p.read_text();assert '- [ ] 8.3 'in s or '- [x] 8.3 'in s;s=s.replace('- [ ] 8.3 ','- [x] 8.3 ',1).replace('32/55 tarefas concluídas,23 abertas','33/55 tarefas concluídas,22 abertas',1).replace('é18 implementados/32 parciais/13 sem prova','é20 implementados/30 parciais/13 sem prova',1);s=s.replace('| 3 | 7.1,8.3 | Completar intervenção e estados de UI;', '| 3 | 7.1; regressões8.3 | Completar intervenção; preservar os estados de UI concluídos em8.3;');s=s.replace('| 4 | 8.2–8.3; interfaces2.6/5/7 |','| 4 | 8.2; regressões8.3; interfaces2.6/5/7 |');p.write_text(s)
note='agent-ui-state-matrix:8.3 concluída por contrato/eventos/hidratação/estados/UI en/pt-BR,54verificações de renderer,checkpoint nativo WaitingForHelp e três rodadas reais Qwen0.5B por suspensão/orientação e cancelamento. Aprovação localizada e risco malformado seguro;cancelamento explícito deixa de ser falha genérica sem apagar efeito incerto. Originais unify:8.3/proactive:5.4 implementados somente no seu critério UI.33/55,22abertas;20/30/13,124cenários/63origens,not-attested. Provas fixture/modelo real separadas; pacote/plataformas/qualidade de9 continuam pendentes. Ver agent-ui-state-matrix-closure-review.md e selo próprio.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;s=p.read_text();s += '' if note in s else '\n\n## Fechamento dos estados de UI — agent-ui-state-matrix\n\n'+note+'\n';
 if name=='traceability.md':
  lines=s.splitlines()
  for i,line in enumerate(lines):
   if line.startswith('| [unify-agent-verification-and-recovery:8.3]')or line.startswith('| [agent-proactive-task-completion:5.4]'):
    line=line.replace('| partial |','| implemented |',1);parts=line.split('|');parts[-2]=' agent-ui-state-matrix: estados/eventos/idiomas,espera e resultados sem sucesso falso,checkpoint preservado; ver revisão de fechamento e relatórios próprios. ';lines[i]='|'.join(parts)
  s='\n'.join(lines)+'\n'
 p.write_text(s)
for item in a['items']:
 if item['source']in ['unify-agent-verification-and-recovery:8.3','agent-proactive-task-completion:5.4']:
  assert item['assessment']=='partial';item['assessment']='implemented';item['criterionProofKind']='behavior';item['criterionProofRef']='agent-ui-state-matrix';item['missingProof']=[];item['evidenceRefs'].append('agent-ui-state-matrix');item['assessmentReason']='Contrato UI completo: fases e resultados distintos,precedência de espera/aprovação,idiomas en/pt-BR,input liberado,nenhum sucesso ao suspender;checkpoint de ajuda preservado. Ver revisão de fechamento.';item['proofScope']='Original UI criterion only. 54 renderer checks; actual main/Rust/SQLite help checkpoint with loopback fixture planner/independent reviewer;3 real Qwen0.5B budget/guidance rounds and3 cancellation rounds. Earlier native intervention/recovery proofs retain their own scope. No full model-quality,all9 scenarios,delivery-platform or release attestation.'
a['counts']=dict(collections.Counter(i['assessment']for i in a['items']));assert a['counts']=={'implemented':20,'partial':30,'unproved':13}
changed=[]
for p,h in list(a['sourceSnapshot'].items()):
 new=sha(p)
 if new!=h:
  assert p in f['sourceSha256']and h==f['sourceSha256'][p],('Unexpected source drift',p)
  changed.append(p);a['sourceSnapshot'][p]=new
newpaths=['src/scripts/verify_agent_ui_state_matrix.cjs','src/scripts/verify_agent_help_checkpoint.cjs','src/i18n/en.json','src/i18n/pt-BR.json',str(c/'agent-ui-state-matrix-closure-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and anchor['sha256']==f['sourceSha256'][p]
  before=(r/'before'/p).read_text().splitlines();after=Path(p).read_text().splitlines();old=[i+1 for i,l in enumerate(before)if anchor['anchor']in l];now=[i+1 for i,l in enumerate(after)if anchor['anchor']in l];ordinal=old.index(anchor['line']);assert len(old)==len(now),(p,anchor['anchor']);anchor['line']=now[ordinal];anchor['sha256']=new
for entry in a['evidenceRegistry'].values():
 for p,h in entry['sourceSha256'].items():
  if sha(p)!=h:
   assert p in f['sourceSha256'] and h==f['sourceSha256'][p],p
   entry['sourceSha256'][p]=sha(p)
paths=newpaths+['src/ui/ChatPanel.tsx','src/ui/i18n.tsx','src/main/chat.ts','src/core/browser_task_runtime.ts','src/security/agent_failure.ts','src/scripts/evaluate_local_budget_ui.cjs','src/tests/agent_activity.test.ts','src/tests/chat_task_outcome.test.ts','src/tests/chat_image_exposure.test.ts','src/tests/browser_task_runtime.test.ts']+[str(r/label/'results.json')for label in ['ui-en','ui-pt-BR','help-checkpoint']+[f'{m}-{n}'for m in ['budget','cancel']for n in range(1,4)]]
a['evidenceRegistry']['agent-ui-state-matrix']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'activeStages':len(a['activePath']),'sourceFiles':len(a['sourceSnapshot']),'classifications':a['counts']},indent=2)+'\n');print('reconciled',len(changed),'new',len(newpaths),a['counts'])
