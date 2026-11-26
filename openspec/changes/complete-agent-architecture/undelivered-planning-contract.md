# Reconciliação de resposta de planejamento não entregue

Incremento de 6.4/4.7, negociado por agent.undelivered-planning.v1. O produtor guarda um recibo volátil da proposta retornada por agent_next_action: request ID, ação, perfil/aba, revisão, geração/fingerprint e estado de reconciliação. O recibo não contém comando, valor, página ou imagem; a marca de repetição é um hash das identidades anteriores. O recibo pertence à tarefa e é substituído por novo planejamento apenas sem trabalho pendente.

## Testemunho do host e barreiras

agent_reconcile_planning_request recebe task_id, profile_id, tab_id, objective_revision, planning_request_id, response_delivered=false e dispatched=false. Esses dois fatos vêm do SDK no processo principal, quando a promessa original continua pendente e é interrompida; não são afirmações do modelo/página nem inferências pela ausência de um resultado. A operação não é ferramenta de planejamento disponível ao modelo.

O Rust recusa testemunho contraditório, outra tarefa/aba/perfil/revisão/request, aprovação explícita já resolvida, resultado operacional (inclusive unknown), avaliação/encerramento registrado ou ausência do vínculo à proposta pendente. A ausência de retorno de comando não prova que um comando já entregue não foi despachado. Sem essa prova do host, não se deve usar a operação para descartar/repetir ações.

Quando o recibo corresponde à proposta ainda não entregue/despachada, o serviço a encerra uma vez e remove sua autorização/expectativa pendente. Objetivo, observação atual, revisão, orçamento consumido e contadores/rodada não são reiniciados. Não se registra execução, efeito ou falha de provider. Proposta externa não executada volta a Requested. Paused continua Paused; a reconciliação não retoma o usuário à força. Outro planejamento ou resultado processado nunca é desfeito por um cancelamento antigo.

A marca de repetição correspondente apenas à proposta não executada pode ser invalidada: repetir esse comando ainda não emitido é uma nova proposta com ID novo, sem inventar falha. Conclusão explícita não apaga marcas de ações anteriormente executadas. O ledger preserva motivo codificado e não aprende a tentativa como sucesso/falha operacional.

## Resposta, ACK e cliente

A resposta agent_planning_reconciled tem exatamente planning_request_id, disposition, action_id, proposal_generation e state. Disposition é no_proposal (referências nulas), discarded ou already_reconciled (referências da proposta). O ACK da 17ª operação é de tarefa/observação, com ação/geração de ação nulas: o recibo não é autorização para executar. Referência, schema, estado e ACK são conferidos antes de aplicar contexto/eventos no cliente.

Ao abortar/expirar agent_next_action, o SDK bloqueia outra decisão dessa tarefa, remove o pedido original da fila de recepção e solicita cancel do request ID. Com a capacidade nova e escopo aceito, aguarda o ACK do cancel, solicita reconciliação com o testemunho não entregue/não despachado e só libera a tarefa depois da confirmação válida. A promessa original então rejeita com o AbortError/timeout original; nunca entrega a ação descartada. Retorno/eventos antigos continuam ignorados. Um chamador que usa Promise.race/guardas externas precisa aguardar essa promessa de pedido/reconciliação antes de tentar novamente.

Confirmação inválida, escopo perdido, conexão substituída ou falha de reconciliação mantém nova decisão bloqueada e produz PlanningReconciliationError. Serviço antigo pode interromper o pedido, mas não habilita retry silencioso sem recibo. O processo inteiro não é cancelado para resolver essa corrida. A semântica não se estende a crash/restauração, autorização reutilizável ou ações que possam ter sido entregues/despachadas; 7.3/7.4 permanecem abertos.

## Provas e trabalho restante

- Serviço/RPC Rust com planner HTTP sintético: proposta preparada, testemunhos inválidos recusados, descarte/ACK único, orçamento e pausa preservados, nova proposta idêntica com ID diferente e nenhuma execução/falha inventada. Request antigo não descarta a proposta seguinte; aprovação resolvida, resultado unknown e avaliação impedem descarte.
- Cliente com AbortSignal e timeout: promessa permanece pendente até reconciliação, retornos/eventos antigos não se aplicam, confirmação de outro pedido/escopo/estado/ação é recusada antes de aplicar eventos, e serviço legado não libera nova decisão sem prova.
- Smoke no IPC privado real (SDK Node + binário Rust release): uma resposta é retida após a proposta estar preparada; o SDK a cancela/reconcilia sem entregá-la a executor, ignora sua liberação tardia e obtém uma proposta nova na mesma tarefa. O planner é fixture sintética. Esse caso não emite comando no browser; os demais casos do smoke exercitam Electron/CDP/Qwen/ShowUI reais com planner/avaliador externos de fixture.

A fronteira de resposta preparada durante cancelamento identificada em request-cancellation-contract.md fica tratada para o host vivo e escopo válido. O transporte de imagem/contexto de recuperação ainda não foi adicionado a agent_next_action; 6.4 permanece aberta. Este recibo é volátil e não substitui journal ou reconciliação de resultado desconhecido depois de despacho.
