## ADDED Requirements

### Requirement: Entrada única de automação de produção
A automação do navegador SHALL usar o runtime autoritativo com observações atuais, autorização e resultados correlacionados. Entradas legadas opcionais SHALL NOT encaminhar comandos diretamente ao executor fora desse ciclo. O chat IPC, a observação DOM-first e as capacidades de modelos existentes SHALL ser preservados.

#### Scenario: Chat executa uma tarefa
- **WHEN** o usuário solicita uma ação pelo chat do navegador
- **THEN** a solicitação passa pelo runtime ativo e apenas a ação autorizada correspondente à observação atual chega ao executor

#### Scenario: Configuração antiga de ponte local
- **WHEN** uma instalação mantém variáveis antigas de ponte WebSocket
- **THEN** essas variáveis não abrem um servidor de ações nem conectam um executor a um upstream remoto

### Requirement: Capacidades de memória declaradas com precisão
O produto SHALL apresentar apenas as capacidades de memória implementadas e utilizadas, sem anunciar busca semântica/vetorial ou integração Qdrant a partir de caches locais por substring. Experiências verificadas e dados de histórico utilizados SHALL ser preservados.

#### Scenario: Limpeza do legado de memória
- **WHEN** módulos de memória sem consumidores são retirados
- **THEN** o histórico do navegador e a persistência de experiências verificadas do runtime continuam disponíveis

## MODIFIED Requirements

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites de rounds, retries por comando e repetições de passo, mas uma repetição detectada SHALL ser tratada primeiro como correção de prompt; o loop somente aborta quando a correção falhar ou outro limite terminal for atingido. Em qualquer encerramento de loop (conclusão, erro, timeout ou abortamento por ação do usuário), o sistema SHALL notificar o canal IPC liberando imediatamente o bloqueio interativo da UI com status desocupado.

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
- **THEN** o sistema envia o evento de status com `busy: false` e `lastAction: 'idle'` via IPC, restaurando a interatividade do navegador
