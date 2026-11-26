from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');old=read(f['previousValidation']);changed=list(f['sourceSha256']);new=['src/agents/agent_activity.ts'];contract=str(b/'agent-status-hydration-contract.md')
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
Path(contract).write_text('''# Hidratação da atividade pelo status IPC — 8.3 parcial

agent-get-status devolvia somente interactionWait. A inscrição nova que não recebesse outro evento ao vivo via busy=true sem a fase atual; o cabeçalho perdia verificação/recuperação mesmo com a apresentação de fases implementada. O main agora conserva apenas a atividade de um vocabulário fechado no controle ativo e a projeta em AgentStatusProgress. A redução de rótulos usa o mesmo helper puro no main e renderer, evitando catálogos divergentes. Nenhum comando, alvo, thought, conteúdo, mensagem de ajuda ou objetivo é retido nesse snapshot.

getChatStatusProgress aplica as mesmas guardas físicas de janela/perfil/partition/revisão de lifecycle/aba viva/controlador atual/cancelamento/finalização usadas para a espera. Cópias não podem alterar o cache. Espera vigente tem prioridade; sua liberação muda atividade para observação, evitando reapresentar execução antiga. Encerramento retira o controle ativo e a consulta não restitui atividade. O getter de espera específico é preservado. agent-get-status continua exigindo caller confiável e só busca progresso quando o serviço está ocupado; dados desta projeção não concedem autoridade ou autorização. Declaração global descreve a união de snapshot; eventos runtime e decisões Rust são preservados.

Oito testes novos conferem snapshots fechados no renderer, cópia independente, janela estrangeira, lifecycle, partition, fechamento, cancelamento/finalização, preferência por espera e remoção de dados brutos. Os testes de observeAgentStatus já verificam inscrição antes de consulta, descarte de snapshot após evento vivo e descarte após desmontagem. Sessão recuperada/reload com lifecycle novo não pode recuperar cache do owner anterior. A prova não afirma continuidade de execução através de destruição/recriação do renderer.

Em processo Electron/React/Chromium/SDK/Rust real, com planejador/avaliadores/consentimento/foco de fixture e tarefa ativa, um inspector somente de leitura chamou o getAgentStatus normal do renderer. A resposta foi busy=true com activity=planning. CUA observou Planning, enviou tecla e clique nativos, observou espera e resposta/recibo com status ocioso, Stop removido e input restaurado. O checkpoint confirmou retomada da mesma tarefa, orçamento sem reset e nenhum ato do agente; o clique CUA produziu o efeito. Encerramento exit0 e perfil removido. Isso não é inferência de modelo, pacote instalado, ciclo lock-unlock, teste de todas as fases ou todos os E2E.

Evidência em docs/evidence/complete-agent-architecture/agent-status-hydration/validation.json, native-snapshot.json e cua-intervention/results.json/cua-ui-receipt.json. Typecheck/build/lint e suíte completa são exigidos após atualizar o inventário, com snapshots anteriores e âncoras por ordem preservados. Rust/binário e decisões de modelo não mudam. Quatro módulos JS e bundle UI podem mudar; a lista exata do candidato fica em compiled-delta.json. A prova de pacote anterior é histórica para seus bytes, sem renovação implícita.

8.3 e 9.3 mantêm os critérios integrais restantes. 32/55 tarefas, 23 abertas;18/32/13 origens;124cenários/63origens;not-attested. Sem novos modelos/downloads, conta/cloud, assinatura, commit ou publicação.
''')
summary='agent-status-hydration:8.3/9.3 parciais. IPC de status hidrata atividade fechada e sem conteúdo só para owner vivo; espera prevalece, liberação reobserva, cancelamento/finalização/lifecycle invalidam snapshot. Oito testes novos; processo Electron ativo confirmou activity=planning pelo IPC normal e CUA observou intervenção/retomada/recibo/idle, orçamento preservado; julgamentos fixture. Fontes/JS/UI atuais diferem do pacote histórico.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver agent-status-hydration-contract.md e selo próprio.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 with(b/name).open('a')as out:out.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for row in a['activePath']:
 if row['path']in changed:
  previous=(r/'before'/row['path']).read_text().splitlines();current=Path(row['path']).read_text().splitlines();assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in previous[row['line']-1]
  ordinal=[i+1 for i,line in enumerate(previous)if row['anchor']in line].index(row['line']);row['line']=[i+1 for i,line in enumerate(current)if row['anchor']in line][ordinal];row['sha256']=sha(row['path'])
for p in changed:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for p in new:a['sourceSnapshot'][p]=sha(p)
for e in a['evidenceRegistry'].values():
 for p in changed:
  if p in e['sourceSha256']:assert sha(r/'before'/p)==e['sourceSha256'][p];e['sourceSha256'][p]=sha(p)
paths=changed[:7]+new+[contract];a['evidenceRegistry']['agent-status-hydration']={'kind':'scoped-status-snapshot-tests-and-native-chat-ipc-cua','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
compiled={p:sha(p)for p in old['compiledSha256']};compiled['dist/agents/agent_activity.js']=sha('dist/agents/agent_activity.js');delta={p:{'before':h,'after':compiled[p]}for p,h in old['compiledSha256'].items()if compiled[p]!=h}
(r/'compiled-current.json').write_text(json.dumps(compiled,indent=2)+'\n');(r/'compiled-delta.json').write_text(json.dumps({'changed':delta,'added':['dist/agents/agent_activity.js'],'nativeBinaryUnchanged':sha('target/release/oyvyo-agent')==old['candidateSha256'],'packageRenewed':False},indent=2)+'\n')
print(json.dumps({'updatedAudit':True,'compiledChanged':list(delta),'compiledTotal':len(compiled),'progressUnchanged':True}))
