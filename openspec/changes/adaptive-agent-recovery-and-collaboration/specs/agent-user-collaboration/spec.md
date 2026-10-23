## Purpose

Permite que o usuário intervenha enquanto uma tarefa está ativa, ensine o agente por demonstração ou orientação e retome a mesma tarefa após ajudar a resolver uma dificuldade.

## ADDED Requirements

### Requirement: Detectar intervenção durante uma tarefa
Quando uma tarefa estiver ativa, o sistema SHALL monitorar evidências de atividade humana relevante na aba da tarefa. Ao detectar ou suspeitar de intervenção, o runtime SHALL suspender novas mutações do agente, invalidar decisões dependentes do estado anterior e reconciliar uma observação atual antes de continuar. A origem de uma mudança SHALL permanecer desconhecida quando não puder ser determinada com evidência suficiente.

#### Scenario: Usuário modifica a página durante o planejamento do agente
- **WHEN** uma interação humana muda o estado da página enquanto o agente está planejando
- **THEN** o agente suspende a ação planejada, atualiza a página observada e mantém o objetivo da tarefa para reconciliação

#### Scenario: Atividade humana pode estar em curso
- **WHEN** o runtime não consegue determinar se o usuário terminou de operar a página
- **THEN** o runtime continua observando sem emitir novas mutações até que o usuário pare de atuar ou o estado observado permita conciliar a intervenção

#### Scenario: Alteração de origem incerta
- **WHEN** a página muda e as evidências não identificam se a mudança veio do usuário ou do próprio site
- **THEN** o agente registra a proveniência como incerta e não trata o evento como demonstração humana confirmada

### Requirement: Aceitar orientação do usuário durante uma tarefa ativa
O canal de orientação SHALL permanecer disponível durante uma tarefa ativa. Uma mensagem recebida nesse estado SHALL poder ser associada à tarefa existente como resposta, correção ou mudança explícita do objetivo, sem ser rejeitada apenas porque o agente está ocupado.

#### Scenario: Usuário orienta a tarefa em andamento
- **WHEN** o usuário envia uma mensagem para orientar ou corrigir o agente durante a execução
- **THEN** a mensagem é conciliada com o objetivo e estado atuais e entregue à tarefa existente

#### Scenario: Orientação permite nova recuperação após um impasse
- **WHEN** o usuário envia orientação durante espera por ajuda ou após uma intervenção detectada
- **THEN** o agente reinicia o ciclo atual de escalonamento, reconsidera a tarefa com a orientação e preserva o histórico de tentativas para não repetir ações sem justificativa

#### Scenario: Usuário muda explicitamente o objetivo
- **WHEN** a mensagem do usuário altera o pedido original em vez de somente explicar a página
- **THEN** o agente atualiza o objetivo pendente com base nessa instrução e confirma entendimento por seu comportamento ou resposta

### Requirement: Pedir ajuda antes de abandonar uma tarefa recuperável
Quando as estratégias disponíveis, incluindo escalonamento de modelo configurado, não permitirem uma próxima decisão fundamentada, o agente SHALL preservar a tarefa e solicitar assistência ao usuário antes de declará-la falha. O pedido SHALL explicar o bloqueio e solicitar uma contribuição concreta sem presumir uma resposta.

#### Scenario: Recuperação automatizada não resolve o impasse
- **WHEN** o limite de recuperação automatizada é atingido e a etapa continua sem solução verificada
- **THEN** o agente entra em estado de espera por ajuda e solicita ao usuário orientação ou demonstração específica

#### Scenario: Nenhum modelo maior está disponível
- **WHEN** o agente local não consegue diagnosticar o impasse e não há um modelo maior configurado disponível
- **THEN** o agente preserva objetivo, observações e tentativas e pede ajuda ao usuário

#### Scenario: Tarefa aguarda resposta
- **WHEN** o agente aguarda assistência do usuário
- **THEN** a tarefa aparece como aguardando ajuda, distinta de sucesso, falha, cancelamento ou espera por autorização

### Requirement: Aprender com demonstrações humanas
O sistema SHALL relacionar uma intervenção humana observável com o estado anterior e suas consequências posteriores. Ações atribuídas ao usuário SHALL ser distinguidas das ações do agente quando a origem for conhecida. Uma intervenção só SHALL ser promovida a experiência bem-sucedida quando a etapa relevante for posteriormente verificada.

#### Scenario: Demonstração resolve a etapa pendente
- **WHEN** uma sequência de ações humanas resolve uma etapa que o agente não conseguia completar e a observação confirma o resultado esperado
- **THEN** o agente registra essa sequência como experiência assistida, incluindo a evidência de resultado

#### Scenario: Intervenção não resolve a etapa
- **WHEN** a sequência humana não produz o resultado esperado ou não pode ser confirmada
- **THEN** o sistema preserva a origem e observações disponíveis sem rotular a experiência como solução bem-sucedida

#### Scenario: Mudança realizada pelo usuário precisa ser mantida
- **WHEN** o agente retoma depois de uma intervenção humana
- **THEN** ele considera o estado atual como ponto de partida e não reverte ações do usuário sem instrução explícita

### Requirement: Retomar a mesma tarefa após assistência
Após receber orientação ou uma intervenção humana, o sistema SHALL reconciliar a página com o objetivo e as etapas pendentes da tarefa original. Quando a evidência atual confirmar que o bloqueio foi resolvido e os sinais não indicarem que o usuário continua atuando, o agente SHALL retomar automaticamente a mesma tarefa, sem exigir uma instrução explícita de devolução do controle. O agente SHALL preservar as alterações humanas que contribuem para o objetivo.

#### Scenario: Retomada automática após demonstração
- **WHEN** uma resposta ou demonstração humana fornece evidência suficiente de que uma etapa pendente foi concluída e o usuário não está continuando a interação
- **THEN** o agente incorpora essa etapa na tarefa existente e continua automaticamente da próxima etapa necessária, sem exigir uma mensagem explícita de devolução do controle

#### Scenario: Usuário continua atuando na página
- **WHEN** o agente prepara a retomada mas recebe nova evidência de que o usuário continua alterando a página
- **THEN** o agente invalida a decisão de retomada baseada no estado anterior e espera uma observação atual antes de emitir outra ação

#### Scenario: Intervenção introduz uma mudança não relacionada
- **WHEN** o estado resultante da intervenção não permite determinar como continuar o objetivo original
- **THEN** o agente mantém a tarefa pausada e solicita apenas o esclarecimento necessário para retomá-la

#### Scenario: Usuário cancela enquanto o agente aguarda ajuda
- **WHEN** o usuário cancela a tarefa durante a espera
- **THEN** o agente registra o cancelamento e não retoma ações automaticamente
