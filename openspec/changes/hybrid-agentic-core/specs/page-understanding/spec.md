## ADDED Requirements

### Requirement: Extração e cache da Árvore de Acessibilidade
O sistema SHALL extrair a árvore de acessibilidade da página através de comandos nativos do Chrome DevTools Protocol (`Accessibility.getFullAXTree` ou `Accessibility.getRootAXNode`), mapeando papéis semânticos, nomes acessíveis, estados de foco e caixas delimitadoras em uma estrutura compacta e navegável.

#### Scenario: Extração semântica com coordenadas
- **WHEN** a percepção da página é solicitada para planejamento de ação
- **THEN** o sistema extrai os nós interativos da AX Tree com seus identificadores semânticos e coordenadas relativas ao viewport sem requerer injeção invasiva de scripts

#### Scenario: Atualização incremental após mutações
- **WHEN** a página emite eventos de mutação ou navegação parcial
- **THEN** a representação em cache da árvore de acessibilidade é atualizada pontualmente nos nós afetados
