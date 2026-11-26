# Reserva durável de despacho no checkpoint — 7.3–7.5 parciais

## Contrato instalado

A capacidade `agent.checkpoint-dispatch.v1` estende a operação existente `agent_checkpoint` com `dispatch_action_id` opcional no payload externo de prepare/commit. Permanecem23 operações e protocolo v2. Pedidos comuns mantêm a forma anterior; a resposta só inclui o ID quando solicitado. Não há comando, aprovação ou execução embutidos nesse recibo de metadados.

Rust exige tarefa Executing, ação pendente autorizada com ID/geração atuais, modo fixado no agent_start e destino correspondente. Recusa tarefa cancelada, legado sem modo, ação estrangeira/finish, geração incompatível e reserva tardia após despacho nativo iniciado sem checkpoint. Preparação ainda não abre arquivo nem promove o marcador em memória.

O hash da fonte vincula finalidade/ID, destino, projeção nativa e textos. Preparação comum não pode ser reinterpretada como reserva nem o inverso. A projeção prospectiva usa estágio DispatchReserved e passa pela validação tipada, preservando expectativa, orçamento e ledger; comandos/alvos/aprovações não são serializados. Só após commit, readback exato e conferência de cancelamento o AgentService registra que a reserva foi persistida. Falha de arquivo/CAS/fonte/readback/cancelamento não produz sucesso de reserva.

A repetição exata do commit após perda de ACK devolve a mesma revisão de metadados, sem executar ou consumir orçamento. Nova preparação de reserva da mesma ação já reservada é recusada: não há concessão de outra tentativa. Capturas comuns posteriores conservam DispatchReserved. O recibo não é autorização para repetir o comando; o executor futuro deverá tratar perda de confirmação como incerteza e reconciliar antes de agir.

O ACK da operação correlaciona explicitamente ação/geração para prepare e commit de reserva. Um ACK anterior de get_state ou captura comum pode ter action_id null por descrever aquela operação; isso não prova ausência da ação pendente Rust. SDK valida escopo atual e finalidade, e a preparação passa a exigir vínculo exato nas etapas seguintes. Ação/contexto alterados antes do commit invalidam o caller. Resposta sem ID, ID estrangeiro ou ID não solicitado é recusada antes de ACK/eventos/caches.

A projeção comum reconhece a reserva de página e a reserva nativa. O marcador vivo é retirado ao aposentar/desautorizar a ação e não é restaurado como autoridade. A reconstituição de um checkpoint reservado permanece Suspended, sem comando/observação/aprovação antigos, com reconciliação independente e orçamento preservado.

## Provas

Sete testes Rust novos cobrem estágio prospectivo, prepare sem escrita, finalidade no hash, retry exato sem orçamento adicional, origens inválidas, falha de escrita sem promoção, promoção/ACK pelo handler, cancelamento durante escrita e reconstituição sem autoridade. Dez testes SDK novos cobrem finalidade copiada, capacidade/ID/geração inválidos, ACK sem ação anterior, resposta com ID ausente/estrangeiro/não solicitado e mudança da ação após preparo.

`verify_durable_dispatch.cjs` usa SDK/binário Rust/SQLite reais e leitura Python independente. Obtém ação Rust de um servidor planejador sintético local, passa por autorização quando solicitada e grava reserva com minimizador do registro privado real. Confere estágio, ID, checksum/digest, retry de metadados, recusa de nova reserva, captura comum ainda reservada e orçamento inalterado. Falha por perfil sem diretório não promove reserva; criar o diretório de fixture permite nova gravação válida. Privado não altera o registro normal; a reserva normal persiste após restart, mas lookup de tarefa viva permanece ausente.

Não executa browser, modelo ou restauração do produto. Planejador/permissão/guarda física são fixtures; geração de proposta e checkpoint não significam efeito entregue. A prova Rust de cancelamento usa hook determinístico, sem alegar drenagem de shutdown completa.

## Integração restante

Runtime/chat ainda não chamam automaticamente reserva/captura nas transições. Integrar guarda física e minimizador vivos, gravação antes de despacho e depois de operação/efeito/entrega, com veto seguro e tratamento de incerteza. Não ativar parcialmente um caminho que execute sem gravação necessária. Recibo de reserva não substitui o serviço nativo de despacho de uso único nem autoriza ação por si só.

Também faltam decisão/listagem/admissão/IPC/UI de recuperação, nova observação e reconciliação sem replay, lifecycle/retenção/exclusão e todos os gates de avaliações reais/distribuição/desempenho. Main físico padrão false.18/55,37 abertas,124 cenários/63 origens,10/40/13; aceite not-attested. Nenhum checkbox/origem promovido; revisão pendente de proposal/design/tasks permanece separada.
