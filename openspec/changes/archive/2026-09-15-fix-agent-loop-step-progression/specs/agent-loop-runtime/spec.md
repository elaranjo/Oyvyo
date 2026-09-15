## MODIFIED Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar as fases de montar contexto, obter decisão estruturada, validar comandos, autorizar, executar, observar resultados e decidir entre continuar ou finalizar. A decisão de continuação SHALL usar o estado reconciliado dos passos, e não apenas o `currentStep` informado pelo modelo.

#### Scenario: Ação concluída com continuação
- **WHEN** comandos válidos de um passo são autorizados e sua evidência confirma o critério
- **THEN** o runtime marca o passo como concluído, atualiza a observação e consulta o modelo para o próximo passo pendente

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e sem trabalho pendente
- **THEN** o runtime encerra com sucesso sem executar ação no navegador

#### Scenario: Ciclo completo
- **WHEN** uma interação recebe uma solicitação executável
- **THEN** o runtime percorre contexto, decisão, validação, autorização, execução e observação

#### Scenario: Decisão baseada em página atual
- **WHEN** o modelo precisa escolher uma ação
- **THEN** recebe conteúdo, regiões, elementos, estados e referências da observação atual

#### Scenario: Estado alterado sem navegação
- **WHEN** uma ação altera um componente sem mudar a URL
- **THEN** o runtime atualiza o contexto antes de pedir o próximo comando

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites de rounds, retries por comando e repetições de passo, mas uma repetição detectada SHALL ser tratada primeiro como correção de prompt; o loop somente aborta quando a correção falhar ou outro limite terminal for atingido.

#### Scenario: Modelo em loop
- **WHEN** o modelo continua repetindo um passo já concluído após receber o próximo passo exigido
- **THEN** o runtime aborta, preserva o histórico e informa que a tarefa não foi concluída

#### Scenario: Cancelamento ou perda de conexão
- **WHEN** o usuário cancela ou o alvo CDP fica indisponível
- **THEN** nenhuma nova ação é iniciada e o estado final é `cancelled` ou `failed`

#### Scenario: Limite atingido
- **WHEN** um limite operacional é atingido
- **THEN** o runtime encerra com estado explícito e não executa ações adicionais
