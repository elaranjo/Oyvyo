# Revisão de fechamento da tarefa 1.2

Critério preservado: consolidar contratos Rust/TypeScript de tarefa, revisão, expectativa, operação, efeito/impacto, entrega, recuperação, próximo requisito e capacidades; conferir round-trip, campos desconhecidos, capacidade ausente, resposta obsoleta e rejeição segura sem loop legado.

## Prova por domínio

| Domínio | Contrato/autoridade | Prova atual |
| --- | --- | --- |
| Tarefa e revisão | AgentRuntimeState, AgentOperation, TaskAcknowledgement; Rust detém transições | SDK nativo: início/consulta/pausa/intervenção/objetivo; SDK negativo: tarefa, perfil, aba, revisão e eventos incompatíveis; testes Rust de escopo e objective_change_invalidates_old_effects_and_requires_fresh_observation |
| Expectativa e operação | ActionExpectation, expected_outcome, AgentActionCommand, ActionExecutionStatus v2 | SDK nativo: planejamento → ask → aprovação → recibo estrito; descarte sem recibo; testes Rust strict_operational_result_rejects_changed_proposal_or_contradictory_status_without_consumption; SDK recusa campos extras e expectativa inválida antes de metadados |
| Efeito/impacto | EffectAssessment, EffectEvidence, correlation e barreira pendente | SDK nativo: antes/depois com fingerprints emitidos pelo Rust, avaliação aceita e replay recusado sem alterar cache; tipos Rust validam fontes/gerações/assessor/incerteza; 26 corrupções de efeito/entrega detectam aceitação prematura |
| Entrega/próximo requisito | TaskCompletionAssessment v2 e GoalReconciliation v1 | SDK nativo: pending com requisito → suspensão/retomada → complete com citação; SDK/tipos Rust cobrem uncertain, campos extras, próximo requisito ausente e revisão/observação inválidas; contrato de reconciliação previamente comprovado |
| Recuperação e decisão | RecoveryContext, contadores/ledger/assistance-policy e orçamento Rust | ACK/recuperação recebidos e validados em todas as 17 operações; fluxo nativo cobre teto/retomada sem reset, ajuda revisada e request_help idempotente; unitários preservam versão/enums/limites/contadores e snapshot defensivo |
| Capacidades | Hello e ModelCapabilities; capacidades não concedem permissão | SDK nativo negocia hello e capacidade textual embedded; testes de capacidade ausente antes de start/resume, campos opcionais, hello inválido e 17 corrupções antes de cache/lifecycle; getter/resolve devolvem cópias |
| Envelope, obsolescência e compatibilidade | protocol.v2, opt-ins e identidade da conexão | Rust: operation_acknowledgements_round_trip_and_reject_unknown_authority, assessment_ack_scope_round_trips_and_rejects_unknown_authority_fields e opt-ins ausentes nas respostas legadas. SDK: API legada sem correlação, capacidade ausente, timeout/cancelamento, revisão/generation antiga, filho substituído e eventos tardios; canal inválido não habilita automação |

## Mapa consumido pela conclusão proativa

| Etapa | Entrada → saída correlacionada | Autoridade |
| --- | --- | --- |
| Objetivo | instrução autorizada → task/profile/tab/objective_revision | Rust cria/revisa tarefa; página não muda objetivo |
| Expectativa | proposta → action_id/generation/fingerprint/expected_outcome | Rust valida e retém expectativa pendente |
| Execução | risco/consentimento → envelope → recibo operacional v2 | Rust autoriza; Electron executa somente o envelope; recibo não confirma efeito |
| Efeito/impacto | expectativa + antes/depois → efeito/impacto/evidência | avaliador propõe; Rust confere correlação e consome pendência uma vez |
| Reconciliação | objetivo + evidência atual → complete/pending/uncertain e próximo requisito | Rust valida revisão/geração/citação/requisito; retorno incompatível não avança tarefa |
| Decisão | estado/ledger/orçamentos → continuar/recuperar/ajuda/suspensão/conclusão | Rust decide transição e elegibilidade; SDK/host preservam o resultado |

## Troca nativa e limites

`src/scripts/verify_agent_contract_roundtrip.cjs` utiliza o SDK compilado corrente e o binário release exato, em userData temporário e provider HTTP loopback. As 17 operações têm pelo menos uma resposta de sucesso validada pelo consumidor real. agent_next_action retorna ação, suspensão e ajuda no mesmo contrato; efeito duplicado e início em outro escopo são rejeitados sem substituir o estado aceito. O payload com campo desconhecido é recusado pelo produtor, sem alteração de tarefa: a falha de desserialização tem request_id nulo e o pedido correlacionado termina por timeout limitado, não por confirmação bem-sucedida. Os testes Rust demonstram diretamente a recusa desses campos. Esse limite de diagnóstico não autoriza fallback nem replay.

Planejador, revisão de ajuda, observações e recibos de execução são sintéticos. Nenhum clique, compra, browser executor ou site externo participa desta prova. Não chamar esse teste de E2E browser, sucesso operacional real, inferência do Qwen, qualidade do avaliador ou aceite de produto. O smoke Chromium/CDP separado já validado usa o mesmo SDK/binário e mantém os limites declarados.

O inventário de runtime apresenta objetivo → expectativa → execução → efeito/impacto → reconciliação → decisão. Modelo propõe, Electron coleta/transporta/executa envelope, Rust valida estado, risco, autorização, progresso e ajuda. As guardas comuns e assistência de 6.3/6.5 já estão fechadas por suas próprias revisões. Não foi exigida nesta tarefa a qualidade semântica universal das expectativas ou do julgamento: esses critérios pertencem a 5.x/9.x.

## Conclusão

1.2 atendida pela composição das implementações e provas acima. Promover somente as origens agent-proactive-task-completion:1.1 (mapa/autoridade) e :1.4 (evolução/round-trip/negação segura); :1.2 já estava atendida pelo contrato de reconciliação. Manter os checkboxes históricos de origem e reconciliá-los em 11.1, sem alterar critérios congelados.

Progresso atual 17/55; origens 10 implementadas /40 parciais /13 sem prova. Os números anteriores nas notas de incremento são históricos. Permanecem 2.6, observação/modelos/efeito, intervenção/journal, ferramentas/UI, qualidade real, desempenho e distribuição assinada nos três alvos. A change e o aceite geral permanecem incompletos.
