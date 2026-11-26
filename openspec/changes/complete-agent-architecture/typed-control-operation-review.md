# Compatibilidade de operação e controle — parcial de 5.1

Na preparação tipada, o ator recusa select em tipos nativos que não podem ser HTML SELECT, e type em controles que o executor não aceita como texto. A checagem usa control_type capturado do elemento, não inferência por rótulo ou role; tipo ausente ou desconhecido mantém a verificação ao vivo do executor. Recusa ocorre antes de alocar ID ou enfileirar e usa o orçamento de reparo existente.

Fixtures verificam oito combinações e uma sequência de reparo com ator/provider de teste, confirmando uma única ação admitida. Uma rodada Qwen0.5B com checkbox que inclui control_type realista produziu zero de três referências: aviso e checkbox suspensos, navegação com predicado de texto inadequado. A fixture de checkbox agora contém contexto adicional em relação às rodadas anteriores; não é comparação controlada nem prova de qualidade. Nenhuma ação física foi despachada.

A verificação cobre incompatibilidades conhecidas, não garante que ação, predicado e objetivo estejam semanticamente alinhados. A capacidade pública continua desativada; browser, recuperação privada, modelo holdout e demais critérios de 5.1 permanecem pendentes.
