## Purpose

Garante a importação real de bookmarks Firefox/Safari e histórico Chromium, que hoje retornam vazio ou nunca são populados.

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
