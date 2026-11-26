from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');old=read(f['previousValidation']);changed=list(f['sourceSha256']);new=['src/agents/chat_outcome.ts','src/tests/chat_task_outcome.test.ts'];contract=str(b/'chat-task-outcomes-contract.md')
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
assert 'SYNTHETIC_'not in Path('src/main/chat.ts').read_text()
Path(contract).write_text('''# Resultados finais da conversa — 8.3 parcial

O boolean success e as etapas do plano não distinguiam suspensão, cancelamento, falha e entrega recuperada ainda aguardando recibo. ChatMessage recebe taskOutcome opcional de vocabulário fechado, projetado pelo host a partir do resultado já existente. Cancelamento só é identificado pelo controle explícito, não pela palavra aborted usada também para erro de modelo. Suspensão considera flag/mode; falhas capturadas e erros após placeholder recebem falha/cancelamento pertinente. Nenhum novo estado é imposto ao core Rust, nenhuma aprovação é criada e o protocolo de recibos não muda.

Conclusão recuperada é apresentada como delivery_pending antes da preparação/publicação. Store ausente, owner incompatível, ACK recusado/ausente ou falha mantêm entrega pendente; apenas done confirmado promove completed, preservando prioridade de cancelamento. O boolean de sucesso compatível com os guards existentes não é redefinido como autoridade de entrega. Enquanto houver recoveredDelivery anexado, a UI apresenta pendência mesmo com proposta de completed; depois da recusa/timeout, a metadata pendente permanece sem depender daquela referência transitória. A prova do store é controlada e não substitui o protocolo nativo existente.

ChatPanel apresenta rótulos en/pt-BR junto da resposta. O resumo de objetivos deixa de anunciar todos alcançados para suspensão/cancelamento/falha/entrega pendente mesmo se todas as etapas estiverem concluídas. Mensagens antigas sem metadata conservam sua interpretação anterior, sem receber badge de conclusão inventado; completed contraditório com success=false não cria badge de sucesso. Cada fase nova retira suspensão transitória quando a tarefa retoma. O texto provisório de suspensão passa a ser neutro e traduzido, deixando de atribuir resource_unavailable ao limite global de ações. O resultado detalhado posterior continua vindo do runtime.

Dezoito testes novos: resultados da entrada real de chat com runtime fixture, erro/cancelamento explícito, suspensão sem causa inventada, preparação e publicação de entrega recuperada com store confirmado/recusado/ausente, renderização dos cinco rótulos em ambos os idiomas e recusa de conclusão visual antes de ACK.81 testes focados incluem store de entrega existente e seleção de plano. Não é inferência real nem avaliação de qualidade. Os testes de snapshot adicionados no incremento anterior ganharam sentinelas externas: asserções de callback capturadas pelo catch real do chat não podem produzir passe silencioso.

As falhas iniciais foram do harness: pushTabMessage era mock sem retenção de mensagens; o novo teste precisava reter a mensagem para observá-la. A fixture recuperada também precisava bindTask no registro privado antes do minimizador. Ambas foram corrigidas sem relaxar guards. Logs iniciais preservados. Instrumentação temporária só de diagnóstico foi retirada antes de build/validação final; o produto não contém SYNTHETIC_.

Um processo Electron real com perfil isolado recebeu cinco mensagens fixture pelo canal do seu próprio main e renderizou cada outcome. A UI com etapas completas e delivery_pending não exibiu All goals achieved; capturas de pendência/conclusão foram inspecionadas. O processo encerrou com exit0 e removeu o perfil. Não é tarefa real, modelo, consentimento, ACK nativo real ou pacote instalado. Metadados fixture não atestam semântica da entrega. A checklist React preserva hooks/subscription, aria-live existente e estilos; sem nova biblioteca ou redesign.

Evidência em docs/evidence/complete-agent-architecture/chat-task-outcomes/validation.json, logs, snapshots anteriores, native-results.json e capturas. Typecheck/build/lint e suíte completa após atualizar a auditoria são exigidos. Oito avisos anteriores de tabs.ts são comparados ao snapshot; não são declarados como corrigidos. Fontes/artefatos atuais diferem do pacote anterior, cuja prova permanece histórica. Rust/binário/modelos permanecem iguais.

8.3/9.2/9.3 continuam parciais pelos critérios integrais restantes.32/55 tarefas,23abertas;18/32/13 origens;124cenários/63origens;not-attested. Sem modelos novos/downloads, conta/cloud, assinatura, commit ou publicação.
''')
summary='chat-task-outcomes:8.3/9.2/9.3 parciais. Conversa/plano distinguem conclusão, suspensão, cancelamento, falha e entrega não confirmada; só ACK positivo do store promove entrega recuperada, sem nova autoridade Rust. Texto de suspensão neutro/traduzido;18 testes novos e sentinelas externas reforçam fixture. Electron renderizou cinco mensagens fixture e não marcou objetivos alcançados durante delivery_pending; sem tarefa/modelo/ACK nativo real.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 with(b/name).open('a')as out:out.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for row in a['activePath']:
 if row['path']in changed:
  previous=(r/'before'/row['path']).read_text().splitlines();current=Path(row['path']).read_text().splitlines();assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in previous[row['line']-1]
  positions=[i+1 for i,line in enumerate(previous)if row['anchor']in line];ordinal=positions.index(row['line']);currentPositions=[i+1 for i,line in enumerate(current)if row['anchor']in line];assert len(currentPositions)>ordinal,(row['path'],row['anchor']);row['line']=currentPositions[ordinal];row['sha256']=sha(row['path'])
for p in changed:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for p in new:a['sourceSnapshot'][p]=sha(p)
for e in a['evidenceRegistry'].values():
 for p in changed:
  if p in e['sourceSha256']:assert sha(r/'before'/p)==e['sourceSha256'][p];e['sourceSha256'][p]=sha(p)
paths=[p for p in changed if not p.startswith('openspec/')]+new+[contract];a['evidenceRegistry']['chat-task-outcomes']={'kind':'chat-result-projection-tests-and-native-rendered-fixtures','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
compiled={p:sha(p)for p in old['compiledSha256']};compiled['dist/agents/chat_outcome.js']=sha('dist/agents/chat_outcome.js');delta={p:{'before':h,'after':compiled[p]}for p,h in old['compiledSha256'].items()if compiled[p]!=h}
for p in delta:assert sha(r/'before'/p)==delta[p]['before'],p
(r/'compiled-current.json').write_text(json.dumps(compiled,indent=2)+'\n');(r/'compiled-delta.json').write_text(json.dumps({'changed':delta,'added':['dist/agents/chat_outcome.js'],'nativeBinaryUnchanged':sha('target/release/oyvyo-agent')==old['candidateSha256'],'packageRenewed':False},indent=2)+'\n')
print(json.dumps({'updatedAudit':True,'compiledChanged':list(delta),'compiledTotal':len(compiled),'progressUnchanged':True}))
