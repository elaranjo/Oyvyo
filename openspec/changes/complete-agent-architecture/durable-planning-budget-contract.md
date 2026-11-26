# Reserva durável do orçamento antes da inferência — 7.3/7.4 parciais

## Ordem e autoridade

`agent.checkpoint-planning-budget.v1` é exigida pela fachada de captura automática. O primeiro commit de checkpoint minimizado ativa a reserva para a tarefa viva; preparação isolada e seleção do modo de armazenamento não fingem que já existe um checkpoint. O conjunto acompanha os bindings limitados existentes e é removido ao liberar tarefa/escopo. Uma linha ou journal desaparecido após ativação causa erro, sem downgrade silencioso.

Os três pontos Rust de consumo (proposta, revisão independente de assistência e revisão de repetição textual/visual) incrementam o contador acumulado e aguardam save/CAS/readback antes de chamar o modelo. O teto esgotado suspende antes de outra reserva. Falha de reserva suspende para recuperação operacional e não devolve a unidade consumida em memória; não há inferência posterior autorizada por esse erro. Corrupção/backup incerto, escopo/revisão/aba incompatíveis e orçamento regressivo impedem reserva.

A gravação clona somente o checkpoint já minimizado, atualiza uso/teto de planejamento e marca recuperação suspensa com revisão independente necessária. Não projeta instrução, DOM, estratégia ou resposta nova sem passar pelo minimizador do host. O estado vivo continua planejando após reserva válida; a captura automática posterior grava o resultado atual normalmente. A reserva é consumo de chamada lógica: falha local anterior ao fallback também é cobrada. Não é contagem de todas as tentativas HTTP ou de todas as avaliações do produto.

Não se concede ação, aprovação, retomada ou efeito por esse registro. O restante do histórico corresponde à última captura do host. A reserva não prova persistência de todos os contadores internos modificados durante uma sequência de reparos; a tarefa 7.3 conserva os critérios completos de ledger/estágio/corrupção/retenção/lifecycle.

## Provas

Testes Rust cobrem normal/privado, reservas repetidas, monotonicidade, texto bruto alterado que não entra no registro, releitura após reabrir SQLite, ausência de disco privado, esgotamento sem escrita e ausência de journal ativado que suspende sem refund. Testes de negociação da fachada recusam backend sem a capacidade nova.

`verify_durable_planning_budget.cjs` usa SDK, binário Rust, HTTP local retido e leitor Python/SQLite reais. A tentativa local sem modelo carregado e o fallback externo somam duas unidades já persistidas durante a chamada HTTP. SIGKILL do processo e novo sidecar preservam exatamente o registro, sem instalar tarefa implicitamente. Uma segunda tarefa tem a linha apagada por escritor SQLite externo: nova decisão é recusada, estado suspenso e nenhuma nova requisição HTTP. O provider não retorna conteúdo de modelo; prazos do fixture não são medição de desempenho. Não há browser, inferência real ou restauração admitida pelo produto nessa prova.

Os smokes de captura automática e do App privado ativo são regressões adicionais, com seus próprios limites de fixture. Não substituem a prova específica de crash nem atestam qualidade de modelo, pacote instalado, todos os interleavings ou retomada operacional/UI após restart.

## Trabalho restante

Integrar listagem/decisão/host/IPC/UI/instalação atômica de recuperação, observação e autorização novas, reobtenção de dado redigido e reconciliação de resultado incerto sem replay. Completar todo o ledger/contadores em voo, fases e interleavings de timeout/cancelamento/quit, modelos locais reais e gates de distribuição/desempenho. Preservar 18/55 tarefas, 37 abertas, 124 cenários/63 origens, classificação 10/40/13 e aceite not-attested. Fechamento físico pelo agente continua desabilitado no main; rascunhos de planejamento não foram aplicados.
