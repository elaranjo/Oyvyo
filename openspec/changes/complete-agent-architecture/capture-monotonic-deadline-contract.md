# Prazo monotônico na captura — tarefa 3.3 parcial

`BoundedCapture` dependia somente de `setTimeout`: preparação síncrona ou atraso do event loop podia devolver imagem após o prazo e antes do callback. Cinco regressões falham na fonte anterior: admissão, recibo nativo, recibo de limpeza, guarda intermediária e prazo diferido após escolha humana. A versão anterior compilada também devolve um PNG real do Chromium vencido sob bloqueio deliberado do event loop do host; a falha e os hashes foram preservados.

O gate registra vencimento em relógio monotônico ao iniciar o orçamento. Confere-o antes da operação, em cada `lease.assertCurrent()` e após settlement/limpeza antes da publicação. Ao vencer, aposenta o sinal, inicia limpeza e recusa o resultado. O timer mantém a resposta antecipada em esperas assíncronas; não é a única fonte de validade. O gate continua retendo a operação até os recibos nativo e de limpeza terminarem, sem admitir substituição concorrente. A escolha humana em exportações continua fora do orçamento nativo diferido; cancelamento permanece ativo durante a escolha.

Três processos Chromium independentes da fonte compilada atual recusam o PNG vencido e aceitam captura nova após settlement. O probe não é uma medição de driver travado, nem teste de modelo ou UI do chat. A primeira tentativa encontrou compositor indisponível (`UnknownVizError`); permanece como falha de preparação. O harness passa a aguardar compositor e focar sua própria janela antes do ensaio; esse aquecimento não é retry do gate do produto.

A regressão nativa BrowserManager mantém cancelamento, prazo, perfil, limites de PNG, overlays próprios, página/site preservados, desconexão sem retorno, retorno ao documento e navegação. A matriz de pixels usa explicitamente sRGB na fixture, sem alterar o perfil de cor do produto.

Tarefa 3.3 permanece aberta para revisão integral de captura/geração/estabilidade/lifecycle. Esta correção não preempta código síncrono, não encerra syscall/driver por força nem garante liberação física de uma operação que nunca responde. Qualidade real, recursos/distribuição e os outros critérios mantêm os gates. Nenhum checkbox/classificação/modelo/flag de produto é promovido: 28/55 concluídas,27 abertas;17 implementadas/33 parciais/13 sem prova;not-attested.

Evidências: `docs/evidence/complete-agent-architecture/capture-monotonic-deadline/validation.json`. O selo registra hashes atuais e alterações desde o predecessor, sem renovar provas históricas por rehash.
