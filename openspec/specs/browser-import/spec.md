## Purpose

Define os contratos para detectar e importar favoritos Firefox/Safari, histórico Chromium e formatos compatíveis, apresentando o resultado e preservando o perfil de origem. A existência de leitores no código não significa que o fluxo de interface e o pacote instalado estejam aceitos.

## Requirements

### Requirement: Importação de bookmarks Firefox
O importador SHALL ler bookmarks do Firefox (places.sqlite) em vez de sempre retornar `[]`.

#### Scenario: Importação Firefox bem-sucedida
- **WHEN** o usuário importa bookmarks de um perfil Firefox
- **THEN** os bookmarks são retornados e persistidos

### Requirement: Importação de bookmarks Safari
O importador SHALL ler bookmarks do Safari (Bookmarks.plist) em vez de sempre retornar `[]`.

#### Scenario: Importação Safari bem-sucedida
- **WHEN** o usuário importa bookmarks de um perfil Safari
- **THEN** os bookmarks são retornados e persistidos

### Requirement: Histórico Chromium populado
O campo `history` do resultado de importação SHALL ser populado para navegadores Chromium e suas entradas válidas SHALL ser persistidas por operação idempotente no store do `ProfileContext` que iniciou a importação. A interface SHALL informar quantidades adicionadas, mescladas e ignoradas sem descartar bookmarks importados quando parte do histórico falhar.

#### Scenario: Histórico importado
- **WHEN** o usuário importa dados de um navegador Chromium compatível
- **THEN** o histórico de navegação é retornado, persistido junto com os bookmarks e refletido nas consultas locais

#### Scenario: Reimportação do mesmo perfil
- **WHEN** o usuário importa novamente o mesmo perfil sem novas visitas
- **THEN** nenhuma visita duplicada é criada e o resultado informa as entradas mescladas ou ignoradas

#### Scenario: Falha parcial do histórico
- **WHEN** algumas entradas de histórico são inválidas, inacessíveis ou incompatíveis
- **THEN** as entradas válidas e os bookmarks continuam sendo processados e o resultado informa a falha parcial

#### Scenario: Importação iniciada por um perfil
- **WHEN** uma janela de perfil importa histórico Chromium
- **THEN** as entradas são mescladas somente no store derivado do `ProfileContext` confiável dessa janela

### Requirement: Importação integrada ao store de favoritos
Toda importação de favoritos SHALL gravar no store versionado de favoritos por uma operação única, aplicar a mesma regra de equivalência entre URLs e devolver um relatório com itens adicionados, ignorados e inválidos.

#### Scenario: Importação bem-sucedida com itens mistos
- **WHEN** um perfil importado contém favoritos novos, duplicados e inválidos
- **THEN** somente itens novos válidos são persistidos e o relatório informa as contagens de cada categoria

#### Scenario: Falha antes da confirmação
- **WHEN** a leitura ou validação da origem falha antes de a importação ser confirmada
- **THEN** o store de favoritos permanece inalterado e o erro é apresentado ao usuário

#### Scenario: Pastas importadas
- **WHEN** a origem fornece uma hierarquia de pastas suportada
- **THEN** a hierarquia e a ordem dos itens são preservadas no store de favoritos

### Requirement: Resultado de importação observável
O navegador SHALL apresentar o resultado final da importação e SHALL atualizar todas as superfícies de favoritos após a persistência, sem exigir reinicialização.

#### Scenario: Atualização após importação
- **WHEN** a importação conclui com pelo menos um favorito novo
- **THEN** barra, gerenciador e estado da estrela passam a consultar a coleção atualizada

#### Scenario: Nenhum item novo
- **WHEN** todos os itens da origem são duplicados ou inválidos
- **THEN** o navegador informa que nenhum favorito foi adicionado sem tratar o resultado como falha de persistência

