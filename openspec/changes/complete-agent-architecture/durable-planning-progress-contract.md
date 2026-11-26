# Progresso tipado de planejamento em voo — 7.3/7.4 parciais

## Ordem, conteúdo e falha segura

`agent.checkpoint-planning-progress.v1` é exigida pela fachada de captura automática junto da reserva de orçamento. Após o primeiro commit minimizado, os três pontos de chamada lógica registram a tentativa local/externa antes da reserva/save/CAS/readback. Esgotamento não registra uma nova tentativa. A tentativa reservada pode ser interrompida antes do transporte; o contador não equivale a requisições HTTP físicas.

Os 15 pontos da política de falha dentro de `next_action_with_native_tools` passam por `record_durable_planning_failure`. A política comum primeiro atualiza os contadores/sinais; o broker grava e relê esses metadados antes de continuar ou devolver a saída seguinte. Não consome outra unidade de planejamento por gravar uma falha. Erro de persistência suspende para recuperação operacional, sem reset dos contadores vivos e sem continuar a rodada.

A projeção tipada de `RecoveryCounters` é compartilhada com a captura integral: tentativas/falhas locais e externas, outputs inválidos, rodada e seus limites consumidos, falhas de provider versus rejeições de proposta, sequência de sinal e estado de recuperação externa. O snapshot atualiza também falhas/progresso repetido, último tipo de falha, sinais limitados e identidades/hash da observação. O ledger textual e os demais campos continuam no último checkpoint minimizado do host. Não se inclui o texto inválido do modelo nem erro bruto do provider, imagem, DOM, URL, target ou autorização.

A mesma guarda de tarefa/perfil/aba/revisão/modo, consumo não regressivo, corrupção/backup incerto, revogação e geração histórica monotônica é exigida. O registro de recuperação continua suspenso e exige decisão/reconciliação; o estado vivo pode continuar planejando após gravação válida. API, schema e conjunto das 23 operações autoritativas são preservados; a capacidade nova evita alegar esse comportamento com binário antigo.

## Provas e limites

Três testes Rust adicionais conferem tentativa persistida antes do transporte, falha persistida sem outra chamada, contadores local/externo/rejeição/sinais, erro de gravação que suspende sem refund/reset e esgotamento sem tentativa ou escrita adicional. Testes de negociação da fachada cobrem a ausência da capacidade nova.

`verify_planning_progress.cjs` usa SDK/Rust/HTTP e SQLite com leitor Python independente. Uma tentativa local indisponível, uma resposta externa deliberadamente inválida e o retry externo retido somam três chamadas reservadas e duas falhas/sinais gravados. O teste lê o registro durante o retry, verifica que o sentinel conhecido da resposta inválida não está no checkpoint e aplica SIGKILL. Um sidecar novo mantém exatamente os dados e não instala tarefa implicitamente. A linha removida de outra tarefa ativada também veta inferência e suspende. É fixture de transporte/crash, sem inferência real, comando de browser ou restauração pelo produto.

`verify_durable_planning_budget.cjs` foi atualizado para reconhecer a escrita adicional da falha local antes do fallback, conservando a prova de consumo e crash. Smokes automáticos e App privado ativo são regressões separadas, cada qual com seus limites de fixture. Não transformam essa prova em aceite geral de todos os estados, falhas, providers, modelos ou plataformas.

## Continuação obrigatória

O ledger de ação/hipótese/estratégia permanece dependente da captura integral minimizada do host; este incremento não persiste toda nova proposta textual antes de entregá-la. Completar a decisão/listagem/host/IPC/UI e instalação atômica de recuperação operacional, observação/autorização novas, dado redigido solicitado novamente e resultado incerto sem replay. Continuam todos os critérios de lifecycle/cancelamento/quit/concorrência, modelos reais, distribuição e desempenho. Manter 18/55, 37 abertas, 124 cenários/63 origens, 10/40/13 e aceite not-attested. Main físico continua false; rascunhos de planejamento não foram aplicados.
