## ADDED Requirements

### Requirement: Política de fechamento da última aba

Cada perfil SHALL possuir uma preferência validada para fechar a última aba, com exatamente um modo `new-tab` ou `close-window`, e a preferência SHALL ser consumida pelo domínio de tabs sem duplicar a persistência da sessão.

#### Scenario: Salvar modo válido
- **WHEN** o usuário escolhe um dos modos suportados
- **THEN** a preferência é validada, persistida no perfil atual e aplicada somente a novas operações de fechamento

#### Scenario: Valor inválido
- **WHEN** uma preferência contém modo desconhecido ou tipo inválido
- **THEN** a alteração é rejeitada e o modo anterior ou default seguro permanece efetivo

### Requirement: Política de abertura em primeiro ou segundo plano

Cada perfil SHALL poder definir a política padrão para links e comandos que criam abas, distinguindo primeiro plano de segundo plano sem substituir a intenção explícita de um gesto ou atalho.

#### Scenario: Política de fundo
- **WHEN** a política válida indica abertura em segundo plano e o comando não especifica o contrário
- **THEN** a nova aba é criada sem ativação e a aba de origem permanece selecionada

#### Scenario: Intenção explícita
- **WHEN** o usuário solicita abrir em primeiro plano ou em janela separada
- **THEN** a intenção explícita prevalece sobre a preferência padrão após validação do contexto

### Requirement: Preferência de alternância por uso recente

Cada perfil SHALL armazenar se `Ctrl/Cmd+Tab` alterna pela ordem de uso recente ou pela ordem visual, sem persistir URLs, conteúdo de páginas ou dados privados.

#### Scenario: Alterar modo
- **WHEN** o usuário troca a preferência de alternância
- **THEN** novas alternâncias usam o modo escolhido sem reordenar fisicamente as abas

#### Scenario: Perfil isolado
- **WHEN** duas janelas de perfis diferentes possuem modos distintos
- **THEN** cada janela aplica somente a preferência do próprio perfil

### Requirement: Preferências de apresentação de abas são seguras

O perfil SHALL poder armazenar somente opções enumeradas de apresentação/overflow e limite de entradas fechadas, com limites mínimos e máximos definidos pelo navegador.

#### Scenario: Limite dentro do intervalo
- **WHEN** o usuário escolhe um limite permitido para abas fechadas
- **THEN** o valor é salvo e aplicado sem alterar entradas de outros perfis

#### Scenario: Limite fora do intervalo
- **WHEN** o renderer envia valor negativo, excessivo ou não numérico
- **THEN** a operação é rejeitada e o limite anterior permanece ativo
