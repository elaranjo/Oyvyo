# Intervenção nativa com Mac desbloqueado — prova parcial de 7.1/8.3/9.3

Após confirmação do usuário, três processos independentes do Electron de desenvolvimento receberam input nativo via CUA: intervenção por tecla, tecla mantida e botão do mouse mantido. A UI de cada processo exibiu PUBLIC_ACTIVITY_RECEIPT e a resposta final, removeu Stop e restaurou o campo de instrução. O checkpoint confirmou a mesma tarefa, orçamento sem reset, geração nova e nenhuma ação do agente; um efeito foi produzido pelo clique CUA.

Tecla mantida: 2453 ms; mouse mantido: 2627 ms. O observador somente de leitura capturou isInteracting durante ambos; nenhum novo planejamento ocorreu durante o hold ou antes dos 800 ms de quietude após soltar. Cada processo terminou com código zero, shutdown limpo e remoção do perfil isolado. Fontes, produtor, 81 artefatos compilados e sidecar permanecem nos hashes congelados antes dos ensaios.

Uma tentativa anterior do mouse expirou aguardando input por 300 s e foi preservada em timed-out-before-input; a UI já mostrava suspensão quando observada, sem recibo. Nenhum input foi enviado nessa tentativa. O caso foi repetido em processo novo com os mesmos bytes. A série de tecla bem-sucedida também contém um stream de planejamento de cerca de 85 s antes da intervenção; isso não identifica a causa do contraexemplo histórico de bloqueio/desbloqueio do Mac.

São inputs CUA automatizados no SO real, não operação manual do usuário. Planejador, julgamentos, consentimento e flags de foco/oclusão usam fixtures; não há inferência Qwen, avaliação multimodal real, pacote instalado, assinatura ou teste de ciclo de lock/unlock. Três modos com uma execução aprovada cada não equivalem a três rodadas por cenário de toda a matriz. A prova anterior de pacote contém 80 artefatos e não é renovada para os 81 atuais.

Evidência: docs/evidence/complete-agent-architecture/native-intervention-unlocked/validation.json, results.json e cua-ui-receipt.json de cada modo; holds em cua-hold-observed.json e hold-verified.json. O selo anterior assessment-invalidation-reasons mantém a observação histórica do Mac bloqueado; este incremento resolve apenas sua pendência de input para esses três casos.

Nenhuma tarefa promovida: 32/55 completas, 23 abertas; origens 18 implementadas / 32 parciais / 13 não comprovadas; 124 cenários / 63 origens; not-attested. 7.1, 8.3 e 9.3 continuam parciais, com os critérios completos preservados.
