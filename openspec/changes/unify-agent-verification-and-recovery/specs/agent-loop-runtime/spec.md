## MODIFIED Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar as fases de montar contexto, obter decisão estruturada, validar comandos, autorizar, executar, observar, verificar efeitos e decidir entre continuar, investigar, recuperar, escalar, aguardar ou finalizar. O runtime SHALL ser a autoridade única dessas transições. A decisão de continuação SHALL usar o estado reconciliado dos passos, e não apenas o `currentStep` informado pelo modelo ou a ocorrência de uma mudança na página.

#### Scenario: Ação concluída com continuação
- **WHEN** comandos válidos de um passo são autorizados e sua evidência confirma o critério
- **THEN** o runtime marca o passo como concluído, atualiza a observação e consulta o modelo para o próximo passo pendente

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e sem trabalho pendente segundo o objetivo verificado
- **THEN** o runtime encerra com sucesso sem executar ação no navegador

#### Scenario: Ciclo completo
- **WHEN** uma interação recebe uma solicitação executável
- **THEN** o runtime percorre contexto, decisão, validação, autorização, execução, observação e verificação antes de avançar ações dependentes

#### Scenario: Decisão baseada em página atual
- **WHEN** o modelo precisa escolher uma ação
- **THEN** recebe conteúdo, regiões, elementos, estados e referências da observação atual

#### Scenario: Estado alterado sem navegação
- **WHEN** uma ação altera um componente sem mudar a URL
- **THEN** o runtime atualiza o contexto e verifica a expectativa antes de pedir o próximo comando dependente

### Requirement: Resultado estruturado de ferramenta
Cada comando executado SHALL produzir resultado com estado operacional, tentativa, timestamps, erro e evidência quando aplicável, disponível para a próxima decisão. A evidência SHALL distinguir execução confirmada, falha operacional e estado inconclusivo da página. A confirmação do efeito esperado e seu impacto SHALL ser registrados separadamente do resultado operacional.

#### Scenario: Resultado disponível
- **WHEN** um comando termina
- **THEN** a próxima decisão recebe seu estado, tentativa, timestamps e evidência, incluindo avaliação do efeito quando disponível

#### Scenario: Ação confirmada por estado
- **WHEN** a ação é executada e o snapshot posterior confirma a mudança esperada
- **THEN** o resultado registra execução e efeito confirmados com evidência do estado

#### Scenario: Ação sem evidência suficiente
- **WHEN** a execução termina mas não é possível observar o efeito
- **THEN** o efeito fica inconclusivo e não avança silenciosamente um passo dependente

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites finitos e separados para planejamento, tentativas de execução, recuperação e operação global. Repetição e limites suaves SHALL provocar revisão e recuperação antes da avaliação de assistência; atingir um teto global SHALL suspender a operação explicitamente preservando o contexto, sem declarar sucesso ou inventar dependência humana. Em conclusão, erro terminal, suspensão, espera humana ou cancelamento, o sistema SHALL notificar IPC e WebSocket liberando o bloqueio interativo da UI. Cancelamento explícito e infraestrutura irrecuperável SHALL impedir novas ações.

#### Scenario: Modelo em loop
- **WHEN** o modelo continua repetindo um passo já concluído após receber o próximo passo exigido
- **THEN** o runtime preserva o histórico, revisa a estratégia e aciona recuperação ou escalonamento dentro dos limites, avaliando assistência somente pela política central

#### Scenario: Cancelamento ou perda de conexão
- **WHEN** o usuário cancela ou o alvo CDP fica indisponível
- **THEN** nenhuma nova ação é iniciada, a interface recebe notificação de desbloqueio e o runtime registra `cancelled` no cancelamento ou reconcilia a conexão dentro de prazo limitado antes de declarar `failed` se irrecuperável

#### Scenario: Limite atingido
- **WHEN** um limite operacional é atingido
- **THEN** um limite suave provoca revisão de progresso e um teto global provoca suspensão explícita sem ações adicionais, preservando a tarefa e sem reiniciar automaticamente o orçamento

#### Scenario: Encerramento normal ou por erro desbloqueia a interface
- **WHEN** a interação do agente finaliza com sucesso ou termina por exceção de execução
- **THEN** o sistema envia o evento de status com `busy: false` e `lastAction: 'idle'` via IPC e WebSocket, restaurando a interatividade do navegador

## ADDED Requirements

### Requirement: Recuperação por estratégias verificadas
O runtime SHALL distinguir reparos de planejamento, ações executadas, estratégias verificadas e falhas de provider. Falhas locais de inferência, parsing, decisão vazia, conclusão inválida ou repetição SHALL passar pelo mesmo fluxo de recuperação e escalonamento. O agente SHALL usar o modelo externo configurado quando a recuperação local não produzir uma próxima ação fundamentada, respeitando sua disponibilidade e capacidade.

#### Scenario: Planejamento local esgotado
- **WHEN** reparos locais não produzem decisão válida e existe modelo externo adequado disponível
- **THEN** o runtime escala com expectativa, observações e tentativas anteriores antes de considerar assistência por esgotamento

#### Scenario: Sugestão externa ainda não testada
- **WHEN** um modelo externo propõe uma estratégia válida
- **THEN** o runtime a submete à autorização, execução e verificação antes de classificá-la como falha de recuperação

#### Scenario: Provider falhou sem ação
- **WHEN** uma chamada externa falha antes de gerar estratégia válida
- **THEN** o runtime registra falha de provider separadamente e aplica a política de recuperação sem contar uma estratégia como executada

#### Scenario: Resultado pendente após escalonamento
- **WHEN** uma ação de recuperação acabou e existe avaliação pendente
- **THEN** o runtime reconcilia seu efeito antes de aplicar limites de ausência de progresso

### Requirement: Elegibilidade central de assistência
Pedidos de ajuda SHALL ser admitidos por uma política única somente quando houver dependência humana demonstrada ou recuperação fundamentada esgotada, com escalonamento adequado tentado e avaliado ou indisponibilidade explícita, e nenhuma investigação útil e segura restante dentro do orçamento. O pedido SHALL explicar o bloqueio e a contribuição esperada. Permissões SHALL permanecer distintas de assistência.

#### Scenario: Próxima investigação disponível
- **WHEN** a avaliação é inconclusiva mas existe investigação útil e segura disponível
- **THEN** o agente investiga em vez de pedir ajuda somente por baixa confiança

#### Scenario: Pedido prematuro de ajuda após etapa parcial
- **WHEN** o planejador pede ajuda após uma etapa parcial e ainda há uma próxima ação segura sustentada pelo objetivo e pela observação atual
- **THEN** o runtime trata o pedido como saída de planejamento a recuperar, tenta obter a próxima ação por raciocínio local e escala ao modelo externo adequado se necessário, sem solicitar intervenção humana naquele momento

#### Scenario: Informação exclusivamente humana
- **WHEN** falta uma decisão ou informação que somente o usuário pode fornecer
- **THEN** o agente solicita essa contribuição preservando a tarefa, sem executar tentativas inúteis para preencher uma quota

#### Scenario: Recuperação realmente esgotada
- **WHEN** alternativas fundamentadas foram verificadas sem resolver o bloqueio e o escalonamento falhou de forma verificada ou está indisponível
- **THEN** o runtime pode pedir assistência específica, apresentando o bloqueio e preservando o estado para retomada

#### Scenario: Limite suave isolado
- **WHEN** o adaptador atinge um limite suave sem evidência de dependência humana
- **THEN** ele encaminha o evento ao runtime e não abre um pedido de ajuda por decisão própria

### Requirement: Intervenção humana e retomada automática
O runtime SHALL observar intervenção humana durante a tarefa, suspender novas mutações enquanto o usuário atua, invalidar decisões antigas e retomar automaticamente após reconciliar uma observação atual. Orientações SHALL preservar identidade, histórico e limites da tarefa; alterações reais do objetivo SHALL atualizar sua revisão.

#### Scenario: Usuário destrava sem ser solicitado
- **WHEN** o usuário intervém e resolve um passo durante a execução
- **THEN** o agente espera a interação cessar, verifica seu efeito e continua automaticamente do estado reconciliado

#### Scenario: Resposta de modelo durante intervenção
- **WHEN** uma resposta planejada antes da intervenção chega enquanto o usuário altera a página
- **THEN** ela não causa mutação nem sobrescreve o estado reconciliado

#### Scenario: Orientação sem informação nova
- **WHEN** o usuário pede que o agente continue sem fornecer evidência técnica nova
- **THEN** a reconsideração ocorre na mesma tarefa sem apagar tentativas ou restaurar o teto global, e não depende dessa frase para habilitar uma recuperação antes disponível

### Requirement: Conclusão compatível com a entrega solicitada
O runtime SHALL verificar o objetivo e a entrega solicitada antes de concluir a tarefa. Ação confirmada, resposta sem comandos ou citação isolada SHALL NOT bastar quando houver trabalho pendente. A interpretação SHALL ser agnóstica a sites e widgets.

#### Scenario: Busca com resultados como entrega
- **WHEN** o objetivo solicita abrir resultados de uma busca e a evidência confirma esses resultados
- **THEN** o agente pode concluir sem inventar uma obrigação adicional de produzir relatório

#### Scenario: Pesquisa exige resposta
- **WHEN** o objetivo solicita pesquisar e responder uma pergunta
- **THEN** o agente só conclui após produzir a resposta sustentada nas fontes observadas, além de verificar a navegação necessária

#### Scenario: Apenas preenchimento
- **WHEN** um campo foi preenchido mas a entrega solicitada depende de outra ação ainda não executada
- **THEN** o agente mantém o trabalho pendente, reconsidera a próxima ação a partir do objetivo e da página atual e não pede ajuda enquanto houver um passo seguro e fundamentado

### Requirement: Diagnóstico verificável das transições
O runtime SHALL emitir eventos correlacionados que distingam execução, verificação, estratégia, escalonamento, intervenção, assistência, suspensão e conclusão, com razões e evidências sanitizadas suficientes para reconstruir sua ordem.

#### Scenario: Investigação de ajuda prematura
- **WHEN** uma tarefa pede assistência após executar ações
- **THEN** o histórico permite identificar quais ações ocorreram antes da ajuda, quais foram verificadas e qual condição admitiu o pedido, sem expor conteúdo bruto de página ou imagem
