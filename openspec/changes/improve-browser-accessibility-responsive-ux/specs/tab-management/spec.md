## ADDED Requirements

### Requirement: Tabstrip com padrão de teclado e acessibilidade
A tabstrip SHALL implementar semântica de tabs, seleção única, roving tabindex e navegação por teclado, mantendo ações existentes de criar, selecionar, fechar e reordenar.

#### Scenario: Foco entra na tabstrip
- **WHEN** o usuário navega por Tab até a tabstrip
- **THEN** somente a tab selecionada ou o alvo de foco atual participa da ordem global e expõe seu estado selecionado

#### Scenario: Selecionar tab por teclado
- **WHEN** o usuário move foco para outra tab e aciona sua seleção
- **THEN** a aba correspondente é exibida, anunciada como selecionada e recebe foco conforme o padrão definido

#### Scenario: Fechar por teclado
- **WHEN** o usuário aciona o comando de fechar na aba focada
- **THEN** somente essa aba é fechada e o foco é restaurado a uma tab adjacente válida ou ao botão de nova aba

### Requirement: Reordenação equivalente por teclado
A ordem das abas SHALL poder ser alterada por teclado com o mesmo resultado persistente do drag-and-drop, incluindo anúncio de posição e cancelamento.

#### Scenario: Confirmar reordenação
- **WHEN** o usuário move a aba focada para uma nova posição e confirma
- **THEN** a tabstrip e o gerenciador de abas adotam a mesma ordem e anunciam a posição final

#### Scenario: Cancelar reordenação
- **WHEN** o usuário cancela antes de confirmar
- **THEN** a ordem anterior é restaurada e o foco permanece na aba original
