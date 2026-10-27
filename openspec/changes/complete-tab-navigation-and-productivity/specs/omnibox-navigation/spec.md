## ADDED Requirements

### Requirement: Destino de navegação respeita aba e janela escolhidas

A omnibox SHALL permitir que comandos de navegação sejam direcionados à aba ativa, a uma aba existente selecionada nas sugestões ou a uma nova aba/janela em primeiro ou segundo plano, sem misturar o contexto do remetente.

#### Scenario: Seleção de aba aberta
- **WHEN** o usuário confirma uma sugestão que representa uma aba aberta
- **THEN** a aba e sua janela são ativadas sem criar navegação duplicada

#### Scenario: Abrir consulta em aba de fundo
- **WHEN** o usuário confirma uma pesquisa com o comando de nova aba de fundo
- **THEN** a pesquisa é aberta em uma nova aba do mesmo perfil, sem trocar a aba ativa ou o alvo CDP

#### Scenario: Janela indisponível
- **WHEN** o destino solicitado pertence a uma janela fechada ou contexto não autorizado
- **THEN** a omnibox retorna erro acionável e não cria uma aba com contexto substituto silencioso

### Requirement: Comandos de navegação são idempotentes por intenção

Cada confirmação ou atalho SHALL produzir no máximo uma operação de navegação, troca ou abertura, mesmo quando o evento também é capturado pelo conteúdo web ou pelo renderer.

#### Scenario: Enter capturado uma vez
- **WHEN** o usuário confirma a URL enquanto a página possui foco ou um listener de teclado
- **THEN** somente uma chamada de navegação é iniciada e a edição é encerrada com o destino correto

#### Scenario: Atalho durante troca de aba
- **WHEN** um atalho de navegação chega enquanto a aba ativa está mudando
- **THEN** o navegador serializa a intenção contra a seleção final e não envia comando ao target anterior

### Requirement: Busca de abas integra-se à edição da omnibox

A busca de abas SHALL poder ser aberta e fechada sem apagar texto em edição de uma navegação; ao ativar um resultado, a edição SHALL ser cancelada e refletir a URL confirmada da aba selecionada.

#### Scenario: Abrir busca durante edição
- **WHEN** o usuário abre o seletor de abas enquanto digita uma URL não confirmada
- **THEN** o texto permanece recuperável durante a busca e nenhuma navegação é iniciada

#### Scenario: Ativar resultado
- **WHEN** o usuário confirma um resultado da busca de abas
- **THEN** a aba é ativada, a edição é encerrada e a omnibox mostra o snapshot confirmado dessa aba

### Requirement: Falhas de comandos de aba são visíveis na omnibox

Falhas ao criar, focar, mover ou navegar SHALL ser retornadas como estado explícito, sem anunciar sucesso ou deixar a omnibox apontando para uma URL não confirmada.

#### Scenario: Criação rejeitada
- **WHEN** o processo principal rejeita a criação de uma nova aba por URL inválida, perfil inválido ou janela indisponível
- **THEN** a interface apresenta a causa acionável, conserva a aba original e não adiciona item fantasma à lista

#### Scenario: Navegação falha
- **WHEN** a tentativa de navegação termina em erro principal
- **THEN** a omnibox mantém o destino tentado no snapshot de erro, remove o estado de carregamento e oferece tentar novamente
