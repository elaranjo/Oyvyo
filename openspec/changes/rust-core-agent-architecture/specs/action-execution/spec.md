## MODIFIED Requirements

### Requirement: Estratégia de clique única
O sistema SHALL usar targeting primário via DOM Nativo/CDP com coordenadas matemáticas extraídas do layout do Chromium (`target_id` indexado com `getBoundingClientRect`); IDs SHALL ser renovados após mutações ou navegação de página e somente IDs associados ao estado atual da página poderão ser executados. O targeting por coordenadas visuais estimadas por modelo VLM SHALL operar estritamente como fallback quando o alvo não existir no DOM acessível.

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação de clique é executada para um elemento presente no DOM
- **THEN** utiliza as coordenadas centrais exatas extraídas pelo Chromium via `target_id`, sem necessidade de inferência visual por imagem

#### Scenario: ID visual renovado
- **WHEN** uma interação altera o DOM ou navega para nova página
- **THEN** a próxima ação usa os IDs gerados a partir do novo snapshot do DOM, invalidando referências anteriores

#### Scenario: ID visual obsoleto
- **WHEN** o ID foi produzido antes de uma navegação, scroll ou nova observação
- **THEN** o comando é rejeitado como obsoleto e o runtime solicita nova observação

#### Scenario: ID obsoleto
- **WHEN** um clique referencia um ID anterior à nova observação
- **THEN** o comando é rejeitado e uma nova observação é solicitada

## ADDED Requirements

### Requirement: Despacho nativo de clique e input via CDP
O sistema SHALL despachar eventos de interação (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`) diretamente pelo protocolo CDP a partir das coordenadas calculadas no motor nativo, eliminando a dependência obrigatória de emulação de mouse de SO (`robotjs`).

#### Scenario: Clique direto via CDP
- **WHEN** uma ação de clique é autorizada
- **THEN** o CDP despacha `mousePressed` e `mouseReleased` nas coordenadas centrais exatas com latência total inferior a 20ms
