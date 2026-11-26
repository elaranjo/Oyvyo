# Admissão operacional suspensa com ACK próprio — 7.4 parcial

> Limite histórico: este incremento ainda não admitia observação dedicada. A extensão posterior está em `operational-recovery-observation-contract.md`; ela mantém a execução bloqueada e recusa retry de admissão depois de observar. Os relatórios anteriores preservam seu candidato e escopo.

## Seleção, reserva e instalação

`agent.operational-recovery-admission.v1` anuncia `agent_recovery_admit`, 24ª operação autoritativa. Exige ACK de tarefa no envelope. O host informa seleção explícita recover, perfil normal, tarefa, revisão/digest, revisão do objetivo, budget/estágio/informação faltante esperados e IDs de destino. Não aceita comando, aprovação, regra de permissão, partição privada ou path. O destino ainda é identidade informada pelo host; este incremento não verifica registros Electron de aba/janela/origem.

O serviço confere o journal atual, escopo normal explícito, versão/integridade, fonte exata, ausência de proprietário vivo e destino/capacidade disponíveis. Não expulsa outro proprietário. O writer abre somente arquivo atual existente, sem recriar banco removido ou migrar schema desconhecido. Reconstrução preserva budgets, ledger e contadores; nenhuma regra, target, comando pendente, aprovação, frame ou documento anterior se torna autoridade executável.

Antes da instalação, grava via CAS um claim suspenso, com recuperação independente obrigatória, e confere readback. O claim conserva o estágio histórico e os textos já minimizados. Depois vincula armazenamento, ativação de durabilidade, registro de cancelamento por escopo e flag da tarefa. Erro de validação/CAS/registro ou cancelamento antes da instalação não instala proprietário. Se o claim já foi gravado, pode permanecer suspenso sem proprietário: erro não autoriza replay, e a próxima decisão deve atualizar o token do catálogo.

O recibo contém fonte exata, revisão/digest do claim, estágio anterior, piso histórico de observação, informação faltante e budget preservado. Retry exato do mesmo pedido e destino sobre a instalação ainda suspensa devolve metadados, sem outra gravação ou extensão de orçamento. Mudança da fonte/claim, destino, configuração ou estado recusa retry. Cancelamento continua disponível e encerra o registro persistido, sem reoferecê-lo após restart.

## Barreira até a reconciliação dedicada

A tarefa instalada conserva o gate de recuperação e estado Suspended, sem observação atual, URL ativa, último comando ou autorização anterior. Inclusive quando não há informação redigida, a instalação não conclui a decisão/reconciliação necessária para executar. Havendo informação faltante, ela permanece indicada no recibo.

Uma barreira nativa admite apenas consulta, retry exato e cancelamento até a etapa dedicada posterior. Planejamento, observação comum, checkpoint, estratégia, aprovação, resultado e retomada comuns não podem liberar o gate. O escopo de destino fica reservado também contra novos inícios, resumes e transferências/continuações de outras tarefas enquanto essa instalação estiver pendente. Tarefas terminais/canceladas deixam de reservar o destino.

O ACK informa tarefa/perfil/destino selecionados, revisão de objetivo preservada, geração atual zero e referências de ação nulas. O SDK valida capacidade e pedido fechado; valida recibo, budget, estado suspenso e ACK antes de aceitar contexto/eventos e vincular o armazenamento normal. Piso de observação deve admitir uma geração posterior representável. Registro de pedido no reader permite cancelar antes de processar e observar intenção de liberação do perfil durante admissão. Cancelamento depois da linearização pode exigir consulta/retry/cancelamento da instalação já suspensa; não se afirma ausência de efeitos de metadados em todos os interleavings.

## Provas e limites

Quatro testes Rust adicionais conferem claim único/retry, orçamento não zerado, destino novo sem autoridade antiga, bloqueio de início concorrente/observação comum e cancelamento persistido; token/budget/perfil/revisão/destino recusados; CAS alterado por escritor SQLite externo e intenção de release/cancelamento sem instalação; ACK obrigatório, cancelamento de pedido enfileirado e ACK positivo correlacionado. A ordem claim→instalação é verificada no código e no teste de falha de CAS antes de qualquer proprietário.

Dez testes SDK adicionais conferem admissão positiva, ausência de capacidade/proprietário/abort antes do transporte e rejeições de perfil/budget/revisão/estado/ação antiga/ACK/informação faltante/piso antes de aceitar contexto. As variantes inválidas verificam que o pedido de admissão foi efetivamente enviado, evitando passar só pela ausência de capacidade do fixture.

`verify_recovery_admission.cjs` usa SDK, Rust, reinícios e SQLite/Python reais. Modelos ficam descarregados; tentativas locais indisponíveis geram consumo não zero antes do checkpoint. Após restart, token/budget obsoletos e destino ocupado são recusados sem claim; a admissão recebe ACK, budget, revisão/digest e piso históricos corretos. Confere bindings do SDK, retry sem nova escrita, bloqueio de operações comuns e roubo do destino, cancelamento e exclusão do catálogo após outro restart. A leitura de disco desse probe ocorre depois do ACK; não é uma observação física do intervalo entre commit e instalação. A fonte é planning/suspended, sem comando de browser previamente despachado nesse probe.

O roundtrip de contratos exercita as24 operações com nova admissão após restart. As provas não incluem decisão/UI do produto, registro Electron de destino, reconciliação de efeito incerto com observação nova, execução retomada, inferência real, pacote instalado ou todos os interleavings de lifecycle.

## Continuação para completar 7.4/7.5

Implementar observação/reconciliação dedicada, fornecimento seguro da informação removida, autorização nova e liberação do gate sem replay de ação incerta. Conectar catálogo/seleção/admissão ao host/IPC/UI e runtime, resolver destino/origem em registros atuais, tratar ACK perdido/alteração de contexto/rejeição e provar crash antes/depois de despacho/efeito pela entrada do produto. Permanecem os critérios completos de journal, ledger, normal/privado, lifecycle, qualidade real e distribuição/desempenho.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; main físico false e rascunhos de planejamento não aplicados.
