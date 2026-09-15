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
