## ADDED Requirements

### Requirement: Processamento, normalização e ranqueamento nativo em Rust
O sistema SHALL transferir a normalização dos nós do DOM/AXTree, a limpeza de ruído textual e o cálculo de relevância semântica em relação ao objetivo da tarefa para o módulo nativo `oyvyo-core` em Rust.

#### Scenario: Ranqueamento nativo de nós interativos
- **WHEN** um snapshot com 500 nós da árvore de acessibilidade é capturado via CDP
- **THEN** o módulo Rust normaliza os elementos acionáveis, calcula a similaridade léxica/semântica com a intenção e retorna os $N$ nós mais relevantes em menos de 5ms

#### Scenario: Filtragem de nós irrelevantes ou invisíveis
- **WHEN** nós com dimensões zero, invisíveis ou com papéis genéricos sem nome são processados
- **THEN** o motor Rust descarta esses elementos antes de compor a representação fornecida ao modelo de linguagem

### Requirement: Extração combinada de coordenadas de layout com árvore semântica
O sistema SHALL associar as coordenadas físicas (`top`, `left`, `width`, `height` e centro $[x, y]$) diretamente a cada nó semântico indexado, permitindo que a seleção de um elemento pelo modelo resulte imediatamente na coordenada de clique sem consultas subsequentes ao DOM.

#### Scenario: Associação de coordenadas ao nó
- **WHEN** o snapshot da página é gerado
- **THEN** cada elemento clicável possui um identificador numérico único associado à sua caixa delimitadora matemática precisa
