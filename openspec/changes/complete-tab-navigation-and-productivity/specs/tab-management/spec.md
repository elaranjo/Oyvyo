## ADDED Requirements

### Requirement: Estado avançado de abas é publicado de forma atômica

O gerenciador SHALL publicar, junto ao estado básico, janela, posição, fixação, grupo, mute, audibilidade, loading e revisão de cada aba em snapshots coerentes, sem permitir combinações parciais entre lista, barra, sessão e agente.

#### Scenario: Atualização de metadado
- **WHEN** uma aba é fixada, silenciada, agrupada ou reordenada
- **THEN** observadores recebem uma atualização lógica contendo todos os campos relacionados à operação e nenhum estado intermediário inválido

#### Scenario: Transferência entre janelas
- **WHEN** uma aba é movida para outra janela autorizada
- **THEN** ela deixa o snapshot da origem e aparece uma única vez no destino com identidade, conteúdo, grupo compatível e seleção coerentes

#### Scenario: Falha na publicação
- **WHEN** o renderer ou uma janela desaparece antes de receber o snapshot
- **THEN** o processo principal mantém a autoridade, permite nova consulta completa e não trata uma atualização parcial como estado confirmado

### Requirement: Coleções de abas são delimitadas por janela e contexto

Cada janela SHALL possuir uma coleção ordenada de abas pertencente a exatamente um `ProfileContext`; operações que cruzam perfil, partição privada ou janela não autorizada MUST ser rejeitadas.

#### Scenario: Operação na janela correta
- **WHEN** uma solicitação identifica uma aba pertencente à janela e ao contexto do remetente
- **THEN** a operação pode ser avaliada usando somente a coleção autorizada daquela janela

#### Scenario: Aba de outro contexto
- **WHEN** o renderer tenta ativar, fechar, pesquisar ou mover uma aba de outro perfil ou partição
- **THEN** a operação falha sem revelar URL, título, grupo, áudio ou existência da aba alvo

### Requirement: Estado restaurável não contém runtime

O estado público serializável SHALL excluir `BrowserView`, `webContents`, handles de popup, mensagens do agente, screenshots, credenciais, loading transitório e atividade de áudio corrente, mantendo somente metadados restauráveis sanitizados.

#### Scenario: Snapshot solicitado durante carregamento
- **WHEN** uma sessão solicita snapshot enquanto uma aba navega
- **THEN** o snapshot usa o último destino confirmado válido e metadados persistíveis, sem fingir que o destino pendente foi confirmado

#### Scenario: Reidratação de mute
- **WHEN** uma aba silenciada é restaurada
- **THEN** o mute persistível é reaplicado, mas `audible` começa falso até evento real do novo documento

### Requirement: Operações de aba mantêm uma seleção válida

Após qualquer criação, fechamento, movimento, restauração ou falha de operação, cada janela com abas SHALL possuir uma aba ativa válida ou seguir a política explícita de fechamento da janela.

#### Scenario: Fechar aba ativa em coleção não vazia
- **WHEN** a aba ativa é fechada e outras abas permanecem
- **THEN** a escolha da substituta é determinística, o BrowserView é exibido e o BrowserManager é atualizado antes do evento de conclusão

#### Scenario: Falha ao fechar
- **WHEN** a destruição de uma BrowserView falha antes da confirmação
- **THEN** a aba não é removida somente por uma atualização otimista e o snapshot seguinte representa o runtime real

## MODIFIED Requirements

### Requirement: Links que abrem nova tab preservam a navegação
Quando uma página solicita uma nova janela ou tab, o navegador SHALL criar uma tab independente, selecionar ou manter a seleção conforme a intenção de primeiro/segundo plano, e preservar a capacidade de retornar e alternar para todas as tabs anteriores.

#### Scenario: Link com target blank
- **WHEN** o usuário ativa um link que solicita uma nova janela sem indicar abertura em segundo plano
- **THEN** uma nova tab é criada com a URL solicitada, exibida na coleção correta e selecionada como tab ativa

#### Scenario: Link com target blank em segundo plano
- **WHEN** o usuário usa um comando ou gesto que solicita abrir o link em aba de fundo
- **THEN** uma nova tab é criada com a URL solicitada, permanece na coleção e a tab de origem continua ativa

#### Scenario: Alternância após abertura por link
- **WHEN** uma nova tab foi aberta por link e o usuário seleciona uma tab anterior
- **THEN** a tab anterior volta a ser exibida e a nova tab permanece disponível na `TabBar`

#### Scenario: Navegação independente entre tabs
- **WHEN** o usuário alterna entre tabs com páginas diferentes
- **THEN** cada tab exibe seu próprio `BrowserView` e mantém seu histórico/URL independentemente das demais

### Requirement: Sincronização imediata de estado com o BrowserManager

O módulo de tabs SHALL notificar explicitamente o BrowserManager sempre que uma aba for criada, selecionada, movida, transferida, fechada ou restaurada, fornecendo o identificador e webContents correspondentes antes de publicar sucesso.

#### Scenario: Notificação na troca de aba
- **WHEN** uma operação modifica a aba ativa ou a janela que a contém
- **THEN** o BrowserManager desanexa o target anterior, anexa o novo target autorizado e somente então a operação retorna sucesso

#### Scenario: Target destruído
- **WHEN** o BrowserManager recebe evento de target destruído para a aba atual
- **THEN** a sessão antiga é invalidada, nenhum comando posterior é enviado ao target e a seleção é reconciliada com uma aba válida
