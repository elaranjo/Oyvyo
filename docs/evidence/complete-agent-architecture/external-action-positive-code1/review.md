# Entrega após ação sintética

Na primeira execução congelada (`external-action-positive-holdout1`), revelar o rastreio executou um clique e mostrou BR592, mas a tarefa foi suspensa: o classificador interpretou obter código como `obtain_or_change`, enquanto a revisão escolheu `status_report`. O segundo cenário, revelar valor, passou. Falha e respostas permanecem preservadas.

Uma orientação experimental esclareceu à revisão que um pedido para obter código ou fato exige a entrega deste, enquanto uma consulta de existência pode ser satisfeita por resposta negativa. No estudo direto `external-code-review-guidance`, os 24 julgamentos com orientação corresponderam aos resultados esperados, contra 22/24 na variante anterior; a amostra é pequena e os dois avaliadores usam o mesmo modelo. A orientação foi incorporada sem relaxar o parser nem a trava.

Três processos posteriores (`external-action-positive-code1` a `code3`) passaram 6/6 execuções dos dois cenários já conhecidos, com um clique e recibo por execução. Usaram modelo Ollama autorizado, ChatPanel/IPC em shell sintético e gate habilitado apenas em candidato temporário; faltam holdout novo para esta versão, cenários de regressão e matriz completa. Isto não qualifica a tarefa 12.3 ou o produto.

A primeira regressão integrada posterior (`external-code-booking-regression1`) passou os cinco casos de reserva e pedido já conhecidos, sem falso sucesso na amostra. Uma execução não substitui as três exigidas para qualificação nem holdout novo.
