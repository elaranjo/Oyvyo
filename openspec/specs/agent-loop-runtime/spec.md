## Purpose

Define um ciclo de agente observável e limitado, capaz de decidir ações com contexto atualizado, executar somente ações autorizadas, verificar evidências e continuar ou encerrar sem falso sucesso.

## Requirements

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

### Requirement: Resultado estruturado de ferramenta
Cada comando executado SHALL produzir resultado com estado, tentativa, timestamps, erro e evidência quando aplicável, disponível para a próxima decisão. A evidência SHALL distinguir execução confirmada, falha e estado inconclusivo da página.

#### Scenario: Resultado disponível
- **WHEN** um comando termina
- **THEN** a próxima decisão recebe seu estado, tentativa, timestamps e evidência

#### Scenario: Ação confirmada por estado
- **WHEN** a ação é executada e o snapshot posterior confirma a mudança esperada
- **THEN** o resultado fica como sucesso com evidência do estado

#### Scenario: Ação sem evidência suficiente
- **WHEN** a execução termina mas não é possível observar o efeito
- **THEN** o resultado fica inconclusivo e não avança silenciosamente um passo dependente

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites de rounds, retries por comando e repetições de passo, mas uma repetição detectada SHALL ser tratada primeiro como correção de prompt; o loop somente aborta quando a correção falhar ou outro limite terminal for atingido. Em qualquer encerramento de loop (conclusão, erro, timeout ou abortamento por ação do usuário), o sistema SHALL notificar os canais IPC e de WebSocket liberando imediatamente o bloqueio interativo da UI com status desocupado.

#### Scenario: Modelo em loop
- **WHEN** o modelo continua repetindo um passo já concluído após receber o próximo passo exigido
- **THEN** o runtime aborta, preserva o histórico e informa que a tarefa não foi concluída

#### Scenario: Cancelamento ou perda de conexão
- **WHEN** o usuário cancela ou o alvo CDP fica indisponível
- **THEN** nenhuma nova ação é iniciada, o estado final é `cancelled` ou `failed` e a interface gráfica recebe a notificação de desbloqueio

#### Scenario: Limite atingido
- **WHEN** um limite operacional é atingido
- **THEN** o runtime encerra com estado explícito e não executa ações adicionais

#### Scenario: Encerramento normal ou por erro desbloqueia a interface
- **WHEN** a interação do agente finaliza com sucesso ou termina por exceção de execução
- **THEN** o sistema envia o evento de status com `busy: false` e `lastAction: 'idle'` via IPC e WebSocket, restaurando a interatividade do navegador

### Requirement: Progresso incremental
O runtime SHALL emitir eventos ordenados de fases, comandos, retry, permissão, compactação e conclusão.

#### Scenario: Eventos ordenados
- **WHEN** o runtime processa uma rodada
- **THEN** emite eventos observáveis na ordem das fases executadas

### Requirement: Contexto com compactação
O runtime SHALL medir o contexto, preservar objetivo, plano, mensagem atual e resultados recentes, compactando antes de exceder o orçamento.

#### Scenario: Contexto excedente
- **WHEN** o contexto se aproxima do orçamento
- **THEN** o runtime compacta dados antigos e preserva objetivo, plano e resultados recentes

### Requirement: Loop com observação DOM-first
O runtime SHALL usar DOM renderizado, acessibilidade e layout CDP como evidência primária em cada rodada. Visão SHALL ser solicitada sob demanda quando essas fontes não representarem suficientemente o alvo ou o estado necessário à tarefa. A mudança de vision-first para DOM-first é intencional, motivada pela demora e pelos erros frequentes observados no caminho visual.

#### Scenario: Decisão inicial em página visualmente clara
- **WHEN** a tarefa do usuário pode ser resolvida por um controle visível identificado com alta confiança
- **THEN** o modelo recebe esse controle como alvo provável a partir de DOM/acessibilidade/layout atuais, sem exigir inferência visual

#### Scenario: Marcadores não são fonte primária de compreensão
- **WHEN** marcadores Set-of-Marks são gerados
- **THEN** o runtime os apresenta como grounding de ação, não como a descrição principal do que a página significa

#### Scenario: Nova rodada após mudança de estado
- **WHEN** uma ação muda a tela sem mudar a URL
- **THEN** a rodada seguinte começa com nova observação DOM/CDP e invalida grounding anterior incompatível, incluindo coordenadas visuais quando utilizadas

### Requirement: Uso adaptativo de marcadores
O runtime SHALL gerar ou enfatizar marcadores quando houver ambiguidade, baixa confiança, necessidade de clique preciso, falha de ação, ou ausência de provider com visão suficiente.

#### Scenario: Alvo visual ambíguo
- **WHEN** a visão identifica múltiplos candidatos plausíveis para o pedido do usuário
- **THEN** o runtime usa marcadores e evidências adicionais para desambiguar antes de executar

#### Scenario: Ação recuperada após falha
- **WHEN** uma ação baseada em visão falha ou fica inconclusiva
- **THEN** o runtime re-observa a tela, gera grounding atualizado e instrui o modelo a escolher somente alvos da observação atual

#### Scenario: Provider sem visão
- **WHEN** o provider ativo não consegue analisar screenshot
- **THEN** o runtime preserva o caminho primário DOM/acessibilidade/CDP; se a tarefa depender de pixels, informa a limitação sem alegar análise visual
