from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');old=read(f['previousValidation']);changed=list(f['sourceSha256']);contract=str(b/'assessment-escalation-ui-contract.md')
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
Path(contract).write_text('''# Fase de escalonamento das avaliações do host — 8.3 parcial

O host consultava o avaliador configurado para efeito/conclusão sem uma fase distinta no cabeçalho. AssistantPhase e o catálogo fechado compartilhado passam a incluir escalation; os rótulos en/pt-BR indicam consulta a outro avaliador, sem assumir execução remota ou expor provider, endpoint, alvo, prompt ou imagem.

Os wrappers existentes assessmentProviderPlan/assessmentProviderVision publicam a fase na fronteira protegida da tentativa do provider. A guarda atual é conferida antes e imediatamente depois do callback de progresso, pois o callback pode provocar cancelamento ou revelar atividade humana. Sem contexto atual, o SDK não recebe aquela chamada. Após settlement do SDK, volta a verification somente se a guarda ainda for válida; avaliação aposentada não sobrescreve a espera/fase atual. A referência da chamada continua no conjunto aguardado pelo owner: a fase não abandona settlement nem altera timeout, modelos, prompt, assinatura de observação, orçamento, consentimento ou decisões Rust.

A fase representa tentativa admitida pelo host, não recibo de transporte, capacidade ou julgamento concluído; uma recusa posterior de SDK/capacidade continua sendo erro existente. O wrapper abrange avaliações textuais e visuais de efeito/conclusão. Não se infere fase de escalonamento do planejamento interno Rust só por actionPlanner configurado. As chamadas independentes de impacto histórico de recuperação e reconciliação terminal mantêm seu contrato e não recebem esta fase por inferência; a cobertura integral de escalonamento continua pendente em 8.3.

Cinco testes novos: quatro variantes efeito/conclusão × intervenção/cancelamento no callback demonstram ausência de chamada obsoleta ao provider, tarefa única e nenhuma ajuda prematura. A intervenção reobserva e conclui por evidência local atual; cancelamento não aceita conclusão. Um teste renderiza/hidrata o rótulo em ambos os idiomas e mantém precedência da espera humana. Dois controles existentes verificam escalation antes da chamada e verification após settlement. A primeira fixture de intervenção devolvia uma citação local inválida depois da reobservação e acionava uma nova chamada legítima; foi corrigida para a evidência pública atual, sem afrouxar a recusa de chamada antiga.

Ensaio Electron real recebe fases fixture do próprio main e confere planejamento/escalonamento/verificação/recuperação/finalização/idle, com hashes congelados e perfil próprio removido. A inspeção da captura confirma o novo cabeçalho. É prova de entrega/renderização do canal, não tarefa real, modelo, provider ou aceitação semântica. O snapshot de atividade do main já utiliza o catálogo compartilhado; o teste de hidratação do renderer verifica o novo valor sem mudar a autoridade do status.

Provas em docs/evidence/complete-agent-architecture/assessment-escalation-ui/validation.json. Typecheck/build/lint e suíte completa após reconciliar a auditoria são exigidos; falhas iniciais são preservadas. Fontes/JS/UI mudam, portanto o pacote anterior permanece histórico; Rust/binário e os modelos escolhidos não mudam.8.3/9.3 continuam com os critérios integrais restantes;32/55,23abertas;18/32/13,124cenários/63origens;not-attested. Sem inferência real, download, conta/cloud, assinatura, commit ou publicação.
''')
summary='assessment-escalation-ui:8.3/9.3 parciais. Avaliações de efeito/conclusão do host exibem escalonamento en/pt-BR; callbacks são seguidos por nova guarda antes de SDK e fase volta a verificar só após settlement e em escopo atual. Cinco testes novos + dois controles reforçados; planejamento interno Rust e chamadas independentes mantêm critérios pendentes. Electron confere fases fixture, sem tarefa/modelo/provider real.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 with(b/name).open('a')as out:out.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for row in a['activePath']:
 if row['path']in changed:
  previous=(r/'before'/row['path']).read_text().splitlines();current=Path(row['path']).read_text().splitlines();assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in previous[row['line']-1]
  ordinal=[i+1 for i,line in enumerate(previous)if row['anchor']in line].index(row['line']);row['line']=[i+1 for i,line in enumerate(current)if row['anchor']in line][ordinal];row['sha256']=sha(row['path'])
for p in changed:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for e in a['evidenceRegistry'].values():
 for p in changed:
  if p in e['sourceSha256']:assert sha(r/'before'/p)==e['sourceSha256'][p];e['sourceSha256'][p]=sha(p)
paths=changed[:6]+[contract];a['evidenceRegistry']['assessment-escalation-ui']={'kind':'guarded-host-assessment-escalation-and-ui-fixtures','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
compiled={p:sha(p)for p in old['compiledSha256']};delta={p:{'before':h,'after':compiled[p]}for p,h in old['compiledSha256'].items()if compiled[p]!=h}
for p in delta:assert sha(r/'before'/p)==delta[p]['before'],p
(r/'compiled-current.json').write_text(json.dumps(compiled,indent=2)+'\n');(r/'compiled-delta.json').write_text(json.dumps({'changed':delta,'added':[],'nativeBinaryUnchanged':sha('target/release/oyvyo-agent')==old['candidateSha256'],'packageRenewed':False},indent=2)+'\n')
print(json.dumps({'updatedAudit':True,'compiledChanged':list(delta),'compiledSubjects':len(compiled),'progressUnchanged':True}))
