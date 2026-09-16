# page-understanding Specification

## Purpose
Fornece uma representação estruturada e testável do conteúdo e da interface renderizada, permitindo que o modelo compreenda páginas sem depender de HTML semântico perfeito ou da imagem do viewport.

## Requirements

### Requirement: Extração textual independente do viewport
O sistema SHALL extrair o texto relevante do documento renderizado inteiro, incluindo conteúdo fora do viewport, sem exigir scroll como etapa de leitura.

#### Scenario: Conteúdo longo fora da janela
- **WHEN** uma página contém texto além da altura visível
- **THEN** o snapshot contém esse texto ou informa explicitamente que ele não está disponível por virtualização ou carregamento tardio

#### Scenario: Conteúdo virtualizado
- **WHEN** uma aplicação só mantém parte da lista no DOM
- **THEN** o snapshot marca o conteúdo como parcial e identifica a necessidade de exploração adicional

### Requirement: Reconhecimento de regiões funcionais
O sistema SHALL representar regiões como header, navegação, conteúdo principal, aside, seção, formulário e footer usando evidências combinadas de estrutura, acessibilidade, layout e conteúdo.

#### Scenario: HTML semântico
- **WHEN** a página usa landmarks HTML ou ARIA válidos
- **THEN** as regiões correspondentes são preservadas com sua relação hierárquica

#### Scenario: Layout baseado em div
- **WHEN** uma região é composta por divs sem papel semântico explícito
- **THEN** o sistema pode inferir um papel a partir de agrupamento, posição, texto e layout, registrando evidências e confiança

#### Scenario: Região ambígua
- **WHEN** as evidências não distinguem de forma confiável entre duas regiões
- **THEN** o snapshot usa `unknown` ou confiança baixa, sem inventar uma classificação determinística

### Requirement: Modelo de conteúdo estruturado
O snapshot SHALL separar texto em blocos identificáveis, incluindo títulos, parágrafos, listas, tabelas, artigos, formulários e conteúdo desconhecido, preservando ordem e hierarquia quando observáveis.

#### Scenario: Artigo com hierarquia
- **WHEN** a página contém headings, parágrafos e listas em um artigo
- **THEN** o modelo recebe os blocos na ordem de leitura com seus níveis e texto normalizado

#### Scenario: Conteúdo não textual
- **WHEN** uma região contém imagem, vídeo ou widget sem texto suficiente
- **THEN** o snapshot registra o tipo e os rótulos disponíveis sem fabricar seu conteúdo

### Requirement: Evidências de elementos interativos
O sistema SHALL descrever cada elemento interativo observado com sinais disponíveis, incluindo tag, papel, texto, rótulo, estado, editabilidade, região e comportamento observável, sem converter uma inferência em fato não sustentado.

#### Scenario: Controle semântico
- **WHEN** um botão ou campo possui papel e rótulo acessíveis
- **THEN** esses dados são incluídos diretamente no elemento

#### Scenario: Controle baseado em div
- **WHEN** uma div aparenta ser interativa por layout, cursor, tabindex, evento ou classe
- **THEN** o elemento inclui os sinais encontrados, papel inferido e confiança correspondente

#### Scenario: Controle desconhecido
- **WHEN** não há evidência suficiente para determinar a função
- **THEN** o elemento permanece acionável apenas conforme a evidência observada e pode ter papel `unknown`

### Requirement: Estado da interface
O sistema SHALL capturar estados relevantes da interface, como foco, expandido, selecionado, marcado, desabilitado, visibilidade e conteúdo disponível.

#### Scenario: Menu fechado
- **WHEN** um controle possui painel associado atualmente fechado
- **THEN** o snapshot representa o controle e o estado fechado, sem declarar o conteúdo oculto como visível

#### Scenario: Estado alterado
- **WHEN** uma ação muda o estado de um componente sem trocar a URL
- **THEN** uma nova leitura consegue representar a alteração no snapshot

### Requirement: Entendimento visual como primeira evidência
O sistema SHALL usar uma observação visual limpa do viewport como primeira evidência para entender conteúdo visível, regiões, affordances, hierarquia visual e intenção aparente dos controles antes de depender de marcadores Set-of-Marks.

#### Scenario: Controle visível com texto claro
- **WHEN** a tela exibe um controle como "Start a post", "Write article" ou texto equivalente visivelmente associado a uma ação
- **THEN** o snapshot representa esse controle como evidência visual relevante mesmo que o DOM use divs genéricas, classes opacas ou atributos instáveis

#### Scenario: Conteúdo visual diverge do DOM
- **WHEN** a imagem do viewport contém texto ou affordance que não aparece de forma confiável no texto DOM extraído
- **THEN** o snapshot preserva a evidência visual com confiança, região aproximada e indicação de que a origem é visual

#### Scenario: Página sem modelo de visão disponível
- **WHEN** o provider ativo não suporta análise de imagem
- **THEN** o sistema usa DOM, acessibilidade e marcadores como fallback explícito, sem alegar confiança visual

### Requirement: Fusão de evidências visuais e semânticas
O sistema SHALL combinar evidência visual, DOM renderizado, árvore de acessibilidade, estado de componentes e sinais de layout em um snapshot unificado com origem e confiança por sinal.

#### Scenario: Evidências concordantes
- **WHEN** a imagem, o DOM e a acessibilidade indicam o mesmo controle e finalidade
- **THEN** o snapshot aumenta a confiança do controle e preserva as fontes que sustentam a conclusão

#### Scenario: Evidências conflitantes
- **WHEN** a imagem indica um texto ou finalidade diferente do DOM ou da acessibilidade
- **THEN** o snapshot mantém o conflito explícito e não promove a inferência conflitante a fato determinístico

#### Scenario: Controle semanticamente fraco
- **WHEN** um controle é implementado com divs, ids embaralhados ou classes sem significado estável
- **THEN** a compreensão usa texto visível, posição, agrupamento, tamanho, affordance e estado visual como evidências primárias
