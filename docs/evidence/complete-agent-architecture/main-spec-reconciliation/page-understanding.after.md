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

### Requirement: Fusão de evidências visuais e semânticas
O sistema SHALL combinar DOM, acessibilidade, layout e estado com proveniência e confiança. Evidência visual SHALL ser adicionada somente quando solicitada e vinculada à observação correspondente; conflito SHALL permanecer explícito sem promover inferência a fato.

#### Scenario: Evidências concordantes
- **WHEN** fontes atuais apontam para o mesmo controle
- **THEN** o snapshot preserva as fontes disponíveis e sua confiança sem exigir screenshot em toda rodada

#### Scenario: Evidências conflitantes
- **WHEN** fontes estruturadas e imagem divergem
- **THEN** o runtime registra o conflito e não usa coordenadas obsoletas ou confirmação presumida

#### Scenario: Controle semanticamente fraco
- **WHEN** um controle usa divs ou atributos opacos
- **THEN** o agente usa conteúdo/layout/estado atuais e solicita visão se a estrutura for insuficiente, sem exigir HTML semântico perfeito

### Requirement: Observação DOM-first integrada
A observação consumida pelo caminho real de chat SHALL unificar conteúdo, regiões, controles, estados, acessibilidade e layout do documento atual, vinculando perfil/aba/geração. Alvos SHALL ser efêmeros. Capturas antes/depois SHALL remover overlays, respeitar limites e declarar ausência ou inconsistência em vez de inventar comparações.

#### Scenario: Página estruturada suficiente
- **WHEN** a evidência DOM/CDP representa o alvo e o efeito
- **THEN** o planejamento e a verificação usam essa evidência sem carregar visão obrigatoriamente

#### Scenario: Canvas ou captura inconsistente
- **WHEN** a tarefa exige um alvo visual sem nó utilizável ou a página muda durante captura
- **THEN** visão é solicitada quando disponível, e qualquer associação inconsistente é descartada e reobservada

### Requirement: Contexto relevante e parcialidade explícita
Limites de contexto SHALL preservar objetivo, restrições, expectativa e resultados recentes, selecionar evidência pela tarefa e informar truncamento/virtualização/inacessibilidade. Informação ausente por limite SHALL NOT provar ausência do alvo; o agente SHALL poder solicitar a região ou trecho necessário sem usar scroll como leitura obrigatória do texto já renderizado.

#### Scenario: Informação fora do recorte inicial
- **WHEN** a informação relevante está fora do trecho inicialmente selecionado
- **THEN** o runtime permite consulta adicional ao documento/região e não conclui ausência apenas porque o trecho foi cortado

#### Scenario: Documento parcial
- **WHEN** conteúdo é virtualizado, cross-origin inacessível ou limitado
- **THEN** a observação declara a limitação e a avaliação preserva incerteza quando ela afeta a expectativa
