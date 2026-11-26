# Intervenção nativa durante espera

No ensaio `external-loading-native3`, um clique humano nativo em área vazia interrompeu a espera da tarefa sintética. Após reconhecer a intervenção e reobservar, o sidecar bloqueou uma nova espera como repetição; o modelo propôs então clicar no botão de carregamento, e esse clique ocorreu antes da entrega automática. A execução reprovada e a anterior, cujo contador incluía a intervenção humana como ação do agente, permanecem preservadas.

A política de repetição agora libera apenas o registro da última ação `wait` após intervenção identificada como humana. Não libera cliques, não modifica o orçamento da tarefa nem apaga o histórico independente de tentativas; esperar novamente permanece limitado e não constitui progresso por si só. Um teste Rust verificou que o registro de clique continua bloqueado; os 13 testes da política de repetição passaram.

Em três processos `external-loading-native-fix1` a `3`, o clique nativo em área vazia ocorreu enquanto a espera estava ativa. Cada execução registrou uma intervenção, manteve um único identificador de tarefa, selecionou duas esperas e nenhum clique de agente, e entregou o código após a conclusão automática com recibo no ChatPanel. Cada captura registrou um clique confiável em `HTML`, correspondente à intervenção. O teste usa CUA nativo, modelo autorizado via Ollama, página sintética e gate habilitado apenas em candidato temporário; o shell não é o aplicativo instalado e não cobre teclado, toque prolongado, múltiplas janelas ou crash.

A política ainda precisa de avaliação de repetidas intervenções, mudanças reais de objetivo e regressões completas. Este resultado não habilita o gate nem conclui a 12.3.

A suíte completa do sidecar executada após a alteração passou 583 testes, com 14 ignorados. Esses testes não substituem as validações nativas ou do modelo.
