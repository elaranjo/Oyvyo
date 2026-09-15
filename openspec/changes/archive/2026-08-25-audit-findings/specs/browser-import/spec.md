## Purpose

Garante a importação real de bookmarks Firefox/Safari e histórico Chromium, que hoje retornam vazio ou nunca são populados.

## ADDED Requirements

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
O campo `history` do resultado de importação SHALL ser populado para browsers Chromium, em vez de sempre `[]`.

#### Scenario: Histórico importado
- **WHEN** o usuário importa dados de um browser Chromium
- **THEN** o histórico de navegação é retornado junto com os bookmarks
