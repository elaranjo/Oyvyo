# browser-harness-synchronization Specification

## Purpose
Fornece mecanismos de sincronização determinística para Single Page Applications (SPAs) e páginas dinâmicas, aguardando estabilização de rede, mutações de DOM e layout antes da percepção visual ou execução de comandos.

## Requirements

### Requirement: Estabilidade de rede (Network Idle)
O `BrowserManager` SHALL monitorar requisições de rede em andamento via CDP e aguardar que o número de requisições pendentes permaneça em zero por uma janela mínima configurável (ex.: 500ms) antes de liberar a execução do agente.

#### Scenario: Aguardar carregamento de requisições assíncronas
- **WHEN** uma navegação ou clique dispara requisições assíncronas (fetch/XHR)
- **THEN** o harness aguarda o término de todas as requisições em voo antes de capturar screenshots ou calcular o Set-of-Marks

#### Scenario: Timeout de segurança para conexões long-polling ou streaming
- **WHEN** a página mantém conexões ativas contínuas (WebSockets, SSE ou long-polling)
- **THEN** o mecanismo de Network Idle cede após um timeout máximo (ex.: 5000ms), registrando aviso sem travar o agente

### Requirement: Estabilidade de mutação do DOM
O harness SHALL injetar ou monitorar via CDP um `MutationObserver` que detecta alterações contínuas na árvore DOM da página e aguarda uma janela de silêncio (ex.: 200ms sem mutações) antes de considerar a página estável.

#### Scenario: Renderização dinâmica de componentes em SPA
- **WHEN** um clique abre um modal ou lista que insere múltiplos nós no DOM progressivamente
- **THEN** o harness aguarda a estabilização das inserções no DOM antes de executar a marcação visual

### Requirement: Estabilidade de Layout e Animações
O harness SHALL garantir que elementos não estejam em meio a transições CSS ou animações de layout no momento do cálculo de coordenadas para clique.

#### Scenario: Clique em elemento durante transição
- **WHEN** um menu ou gaveta (drawer) está deslizando na tela
- **THEN** o cálculo das coordenadas centrais é realizado somente após as coordenadas do bounding box estabilizarem entre dois frames consecutivos
