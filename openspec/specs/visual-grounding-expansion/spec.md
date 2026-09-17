# visual-grounding-expansion Specification

## Purpose
Expande o Set-of-Marks (SoM) para cobrir componentes modernos dentro de Shadow DOM e iframes, além de resolver sobreposições visuais entre tags numéricas adjacentes.

## Requirements

### Requirement: Marcação recursiva em Shadow DOM
A rotina de injeção de marcadores SoM SHALL percorrer recursivamente todas as instâncias de `element.shadowRoot` (open shadow roots) no documento para identificar botões, inputs e links encapsulados em Web Components.

#### Scenario: Elementos dentro de Web Components marcados
- **WHEN** uma página contém Web Components que encapsulam botões em Shadow DOM (ex.: YouTube, sites de e-commerce)
- **THEN** os elementos interativos internos recebem marcadores numéricos únicos normalmente acessíveis por `clickId`

### Requirement: Marcação em Iframes
A rotina de injeção de marcadores SoM SHALL inspecionar frames filhos (`HTMLIFrameElement`) acessíveis da página para extrair e marcar elementos interativos, mapeando suas coordenadas globais para o viewport da janela principal.

#### Scenario: Interação com elementos dentro de iframes
- **WHEN** a página renderiza formulários ou widgets incorporados dentro de `<iframe>`
- **THEN** os nós interativos dentro do frame recebem marcadores SoM e suas coordenadas refletem a posição real na tela do usuário

### Requirement: Deslocamento anti-colisão de marcadores adjacentes
O container visual de Set-of-Marks SHALL aplicar um algoritmo de ajuste espacial para evitar que múltiplos marcadores em elementos adjacentes ou em menus densos cubram o texto uns dos outros.

#### Scenario: Menus de navegação compactos
- **WHEN** múltiplos botões ou links estão lado a lado a poucos pixels de distância
- **THEN** as caixas de marcação numérica não se sobrepõem completamente, mantendo os dígitos legíveis

### Requirement: Observação visual sem marcadores
O sistema SHALL capturar e analisar uma screenshot limpa, sem overlays de Set-of-Marks, antes de inserir marcadores visuais na página.

#### Scenario: Primeira observação de uma página
- **WHEN** o agente precisa entender a página atual
- **THEN** a primeira análise visual recebe a tela sem marcadores que possam cobrir texto, botões ou regiões importantes

#### Scenario: Marcadores solicitados sob demanda
- **WHEN** a análise visual identifica o alvo provável mas não consegue aterrar uma ação com confiança suficiente
- **THEN** o sistema pode inserir marcadores e produzir uma nova observação para resolver a ação

### Requirement: Scout Visual Embutido para Grounding de Elementos
O sistema SHALL disponibilizar uma ferramenta de inspeção visual baseada no modelo multimodal embutido (Qwen2-VL-2B) capaz de inspecionar a captura do viewport ativo e detectar caixas delimitadoras (bounding boxes), elementos interativos ou textos de tela para orientar o modelo de raciocínio principal.

#### Scenario: Detecção de elemento por consulta semântica
- **WHEN** o agente de raciocínio solicita a localização de um elemento visual na tela (ex.: ícone de menu ou botão estilizado)
- **THEN** o scout visual processa a imagem do viewport e retorna coordenadas de bounding box e descrição do alvo para resolução do clique

#### Scenario: Fallback para DOM quando o modelo visual não estiver instalado
- **WHEN** o modelo de visão embutido ainda não foi baixado ou está desabilitado
- **THEN** o runtime utiliza extração puramente semântica de acessibilidade/DOM sem quebrar a execução do agente

### Requirement: Grounding de texto visual para alvos acionáveis
O sistema SHALL cruzar texto, regiões e bounding boxes detectados visualmente (via scout visual embutido ou Vision API) com alvos acionáveis atuais antes de transformar uma compreensão visual em comando de clique ou digitação.

#### Scenario: Texto visual dentro de controle clicável
- **WHEN** a visão detecta o texto "Start a post" dentro ou sobreposto a um controle acionável
- **THEN** o alvo acionável recebe essa evidência visual e pode ser selecionado para grounding da ação

#### Scenario: Coordenadas visuais fornecidas pelo scout
- **WHEN** o scout visual embutido identifica a caixa delimitadora de um elemento visual não rotulado no DOM
- **THEN** o sistema aterra o clique nas coordenadas reais calculadas a partir da caixa delimitadora

#### Scenario: Texto visual sem alvo acionável correspondente
- **WHEN** a visão detecta texto relevante mas não encontra alvo acionável compatível na observação atual
- **THEN** o sistema não executa clique direto sem validação adicional e solicita marcador, nova observação ou estratégia alternativa

#### Scenario: Múltiplos candidatos compatíveis
- **WHEN** mais de um alvo acionável corresponde ao texto ou região visual desejada
- **THEN** o sistema preserva a ambiguidade e usa marcadores, proximidade, hierarquia visual ou nova decisão do modelo para escolher
