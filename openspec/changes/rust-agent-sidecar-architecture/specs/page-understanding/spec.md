## MODIFIED Requirements

### Requirement: Entendimento visual como primeira evidência
O sistema SHALL usar DOM renderizado, árvore de acessibilidade e dados de layout do CDP como evidência primária para compreender e aterrar controles da página. A análise visual do viewport SHALL ser invocada apenas sob demanda quando a observação DOM/CDP não representar suficientemente um alvo ou estado visual, e toda evidência SHALL registrar origem, geração e confiança.

#### Scenario: Controle disponível no DOM/CDP
- **WHEN** o viewport apresenta um controle que possui nó acessível ou interativo atual
- **THEN** o snapshot descreve o controle a partir do DOM/AX e associa o retângulo calculado pelo Chromium sem carregar o modelo visual

#### Scenario: Alvo não representado no DOM
- **WHEN** a tarefa exige interagir com canvas, WebGL ou outro conteúdo sem nó utilizável
- **THEN** o snapshot solicita explicitamente o fallback ShowUI e marca os dados visuais com a geração do screenshot e confiança correspondente

#### Scenario: Controle visível com texto claro
- **WHEN** a tela exibe um controle como "Start a post", "Write article" ou texto equivalente visivelmente associado a uma ação
- **THEN** o snapshot representa esse controle como evidência visual relevante mesmo que o DOM use divs genéricas, classes opacas ou atributos instáveis

#### Scenario: Conteúdo visual diverge do DOM
- **WHEN** a imagem atual do viewport contém texto ou affordance que não aparece de forma confiável no DOM extraído e o caminho visual foi solicitado
- **THEN** o snapshot preserva a evidência visual com região aproximada, confiança e geração do screenshot, sem promovê-la a fato DOM

#### Scenario: Página sem modelo visual disponível
- **WHEN** o fallback visual é necessário mas ShowUI não está pronto
- **THEN** o snapshot marca a evidência visual como indisponível e usa DOM/AX/CDP ou pede esclarecimento, sem declarar compreensão visual não realizada

#### Scenario: Página sem modelo de visão disponível
- **WHEN** o provider ativo não suporta análise de imagem
- **THEN** o sistema usa DOM, acessibilidade e marcadores como fallback explícito, sem alegar confiança visual

### Requirement: Fusão de evidências visuais e semânticas
O sistema SHALL combinar dados DOM, acessibilidade, estado de componentes, layout e, quando solicitado, evidência do ShowUI em um snapshot com proveniência e confiança por sinal. Evidência visual SHALL complementar o caminho DOM-first e SHALL NOT substituir evidência semântica atual quando ambas representam o mesmo controle.

#### Scenario: Evidências concordantes
- **WHEN** DOM, acessibilidade, layout e eventual análise visual apontam para o mesmo controle
- **THEN** o snapshot combina as fontes e preserva qual observação sustenta cada sinal

#### Scenario: Evidências conflitantes
- **WHEN** a imagem diverge do DOM ou da árvore de acessibilidade
- **THEN** o snapshot registra o conflito, marca as gerações de cada fonte e impede que coordenadas de screenshot obsoleto sejam usadas como alvo atual

#### Scenario: Controle semanticamente fraco
- **WHEN** um controle usa elementos genéricos, mas apresenta texto, posição ou estado visual identificável
- **THEN** o pipeline tenta primeiro inferir sua função pelas evidências DOM/CDP disponíveis e só aciona ShowUI quando essas evidências não bastarem
