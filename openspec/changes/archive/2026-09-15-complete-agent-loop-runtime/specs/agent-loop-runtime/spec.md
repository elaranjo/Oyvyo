## Purpose

Define um ciclo de agente observável e limitado, capaz de decidir ações com contexto atualizado, executar somente ações autorizadas, verificar evidências e continuar ou encerrar sem falso sucesso.

## ADDED Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar as fases de montar contexto, obter decisão estruturada, validar comandos, autorizar, executar, observar resultados e decidir entre continuar ou finalizar.

#### Scenario: Ação concluída com continuação
- **WHEN** o modelo retorna comandos válidos para um plano com passos pendentes e a execução é autorizada
- **THEN** o runtime executa os comandos, coleta resultados e evidências, atualiza o contexto da página e consulta o modelo para o próximo passo

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e sem trabalho pendente
- **THEN** o runtime encerra com sucesso sem executar uma ação no navegador

### Requirement: Resultado estruturado de ferramenta
Cada comando executado SHALL produzir um resultado com comando, estado, tentativa, duração ou timestamp quando disponível, erro e evidência de verificação quando aplicável; esse resultado SHALL estar disponível para a próxima decisão do modelo.

#### Scenario: Comando verificado
- **WHEN** uma ação altera a URL, o DOM ou outro estado observável esperado
- **THEN** o resultado informa sucesso e inclui a evidência observada

#### Scenario: Comando sem evidência suficiente
- **WHEN** a ação termina mas o critério de sucesso não pode ser confirmado
- **THEN** o resultado informa estado inconclusivo ou falha e o modelo pode corrigir o plano, sem declarar sucesso confirmado

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites configuráveis para rounds, retries por comando, comandos por round, tempo total e tamanho de contexto, e SHALL encerrar com estado explícito quando qualquer limite for atingido.

#### Scenario: Modelo em loop
- **WHEN** o modelo repete comandos já concluídos ou não produz comandos para um passo pendente até o limite configurado
- **THEN** o runtime aborta a interação, preserva o histórico de execução e informa que a tarefa não foi concluída

#### Scenario: Cancelamento ou perda de conexão
- **WHEN** o usuário cancela a interação ou o alvo CDP fica indisponível
- **THEN** nenhuma nova ação é iniciada, ações em andamento terminam de forma controlada e o estado final é `cancelled` ou `failed`

### Requirement: Progresso incremental
O runtime SHALL emitir eventos ordenados de início, resultado, retry, solicitação de permissão, compactação e conclusão para que a interface possa mostrar o estado atual sem esperar a resposta final.

#### Scenario: Execução com múltiplos comandos
- **WHEN** uma rodada contém mais de um comando
- **THEN** consumidores recebem eventos de início e término para cada comando, além do estado da rodada

#### Scenario: Provider não transmite tokens
- **WHEN** o backend não suporta streaming de texto
- **THEN** o runtime ainda emite progresso por fase e comando, sem simular tokens parciais

### Requirement: Contexto com compactação
O runtime SHALL medir o tamanho do contexto, preservar a mensagem atual, o objetivo, o plano, os resultados recentes e as evidências relevantes, e compactar ou resumir o histórico antes de exceder o orçamento configurado.

#### Scenario: Orçamento próximo do limite
- **WHEN** adicionar a próxima observação excederia o orçamento de contexto
- **THEN** o runtime compacta o histórico, emite um evento de compactação e envia ao modelo um contexto dentro do orçamento

#### Scenario: Compactação falha
- **WHEN** não é possível compactar o contexto dentro dos limites
- **THEN** o runtime encerra com falha explícita e não executa nova ação baseada em contexto truncado de forma silenciosa
