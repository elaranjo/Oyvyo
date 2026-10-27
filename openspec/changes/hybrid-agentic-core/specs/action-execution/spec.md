## ADDED Requirements

### Requirement: Priorização de interação semântica via CDP
O sistema SHALL priorizar a resolução de alvos de clique e digitação através da Árvore de Acessibilidade (AX Tree) e despachar comandos de entrada via Chrome DevTools Protocol (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`), recorrendo a Set-of-Marks visual e entrada de nível de sistema operacional somente quando o alvo for semanticamente ambíguo ou renderizado em canvas.

#### Scenario: Interação direta via evento CDP sem emulação de mouse OS
- **WHEN** o alvo da ação possui nó semântico identificável na árvore de acessibilidade com bounding box resolvível
- **THEN** o sistema despacha o clique ou digitação diretamente pelo CDP na aba correspondente sem movimentar o cursor físico do sistema operacional

#### Scenario: Fallback para visão e entrada de sistema
- **WHEN** o elemento desejado não possui representação textual ou semântica confiável no DOM ou AX Tree
- **THEN** o sistema ativa a captura visual, rotulagem visual e executa a interação com verificação de coordenadas
