## MODIFIED Requirements

### Requirement: Estratégia de clique única
O sistema SHALL executar ações de clique através do protocolo CDP (`Input.dispatchMouseEvent`) com coordenadas de viewport calculadas por mira visual ou Set-of-Marks. O sistema SHALL priorizar eventos físicos de hardware simulados sobre invocações de script sintéticas (`element.click()`), garantindo compatibilidade com frameworks modernos (React, Shadow DOM, eventos com verificação `isTrusted`). IDs de marcação SHALL ser renovados após mudanças de página e somente elementos no viewport atual poderão ser alvos de clique.

#### Scenario: Clique físico via coordenadas de tela
- **WHEN** uma ação de clique é autorizada para um elemento identificado visualmente
- **THEN** o ActionAgent despacha eventos nativos de mouse `mousePressed` e `mouseReleased` nas coordenadas exatas `(x, y)` calculadas

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação de clique é executada
- **THEN** usa a estratégia canônica definida, sem ambiguidade entre coordenadas físicas e selectors sintéticos

#### Scenario: ID visual renovado
- **WHEN** a submissão da busca muda o conteúdo da página
- **THEN** a próxima ação de clique usa um ID ou coordenada da nova marcação/observação

#### Scenario: ID visual obsoleto
- **WHEN** o ID foi produzido antes de uma navegação, scroll ou nova marcação
- **THEN** o comando é rejeitado como obsoleto e o runtime solicita nova observação

#### Scenario: ID obsoleto
- **WHEN** um clique referencia um ID anterior à nova observação
- **THEN** o comando é rejeitado e uma nova observação é solicitada
