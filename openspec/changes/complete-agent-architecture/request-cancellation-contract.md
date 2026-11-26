# Cancelamento de chamada e cancelamento de tarefa

Pré-requisito de 6.4/4.7 para transferir evidência visual sem transformar sua invalidação em cancelamento permanente da tarefa. `agent.request-cancellation.v1` negocia o cancelamento independente de agent_next_action. A API do cliente aceita AbortSignal opcional nessa operação e recusa o modo abortável sem a capacidade; pedidos anteriores sem sinal conservam a forma do protocolo.

## Escopos

Cada pedido de planejamento de ação e avaliação visual recebe uma flag própria associada ao task_id. A descoberta de capacidades tem flag própria e não tem task_id; seu chamador a cancela pelo sinal do pedido. Nenhuma flag de pedido é a mesma Arc da flag permanente da tarefa.

`cancel(target_request_id)` interrompe somente esse pedido. Não altera o objetivo, revisão, orçamento, rodada ou flag permanente da tarefa; não cancela outro pedido nem outra tarefa. `agent_cancel(task_id)` marca a tarefa permanentemente e interrompe seus pedidos de planejamento/avaliação visual já registrados. Pedidos posteriores associados à tarefa já cancelada nascem cancelados; a entrada de planejamento também verifica a flag permanente. Outra tarefa continua operável.

O registro acontece na thread leitora antes da fila de execução; a flag fica acessível enquanto o processamento está bloqueado e é removida após a resposta. Conteúdo de página, frames e credenciais não entram nesse registro, que contém apenas identidade e flag. Pedido desconhecido/expirado não autoriza alterar proposta, aprovação ou resultado de ação.

## Transporte e resultado

Planejamento textual externo de agent_next_action agora usa o transporte HTTP cancelável já empregado em imagens. A construção nativa de payload/autenticação/authority e o prazo limitado permanecem; não há retry adicional por cancelamento. A inferência local recebe a flag do pedido. Cancelamento observado antes de planejar ou antes de aceitar a saída retorna request_cancelled e não cria proposta; cancelamento explícito da tarefa permanece task_cancelled. Tentativa realmente iniciada permanece contada, mas cancelamento não é falha de inferência/provider nem estratégia refutada.

O cliente emite cancel também no timeout dos tipos negociados agent_next_action, provider_vision_assessment e provider_model_capabilities. Não emite agent_cancel por esse timeout; respostas/eventos tardios de pedidos já fechados continuam descartados. O cancel RPC não se cancela recursivamente. A capacidade não promete cancelamento de macro_plan, listagens ou de toda operação do sidecar.

## Provas e limites

- Registro: cancelar um pedido não atinge outra chamada, flag permanente ou tarefa; cancelar a tarefa interrompe seus pedidos de planejamento/visão e pedidos visuais posteriores.
- Serviço: pedido previamente cancelado não cria nem mesmo uma proposta de conclusão explícita; uma nova chamada pode continuar na mesma tarefa.
- HTTP sintético: servidor parado após aceitar conexão é interrompido e uma segunda proposta externa válida chega na mesma tarefa em menos de dois segundos, sem falha externa ou reset de objetivo/revisão/orçamento.
- Cliente: AbortSignal e timeout enviam cancel do request ID correto sem agent_cancel; retorno/eventos tardios são ignorados; capacidade ausente impede o modo abortável.

**Fronteira identificada neste incremento, posteriormente tratada por undelivered-planning-contract.md:** cancelar um pedido não prova que uma resposta já preparada não criou proposta pendente. Uma corrida após o commit da proposta/antes de o host aceitar a resposta precisa de reconciliação correlacionada antes de repetir planejamento. Este incremento não descarta automaticamente uma ação que possa ter sido entregue/despachada. A integração visual de 6.4 deve tratar essa fronteira antes de assumir retomada automática após invalidação de frame; journal/resultado desconhecido continuam em 7.3/7.4. O transporte de imagem de recuperação ainda não foi adicionado ao pedido de ação. 6.4 e 4.7 permanecem abertos.

A extensão agent.undelivered-planning.v1 trata essa corrida no processo vivo com testemunho de não entrega/não despacho, sem presumir segurança para ação já processada. O repasse visual, o restante de 4.7 e a retomada durável continuam pendentes.
