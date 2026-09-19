## Why

Várias mudanças de navegador precisam separar dados por perfil, mas hoje não existe uma identidade confiável que atravesse janelas, sessões Electron, stores e IPC. Sem uma foundation única, cada feature criaria seu próprio namespace, ciclos de dependência e riscos de vazamento entre perfis.

## What Changes

- Criar um registry versionado de perfis com IDs opacos, estado de migração e perfil selecionado.
- Tornar `ProfileContext` imutável e obrigatório na criação de janelas, abas, sessões, stores e serviços profile-scoped.
- Resolver uma partição Electron persistente exclusiva por perfil, sem aceitar nomes de partição vindos do renderer.
- Fornecer uma storage factory versionada para que features persistentes abram stores somente dentro do namespace do perfil proprietário.
- Migrar o estado global legado por cópia, verificação e checkpoints para um perfil inicial `Default`, com retomada idempotente.
- Autorizar IPC profile-scoped derivando o perfil do `webContents.sender`, nunca de um profile ID arbitrário informado pela UI.
- Expor contratos internos para changes de histórico, favoritos, permissões, downloads, credenciais e settings consumirem sem depender umas das outras.

## Capabilities

### New Capabilities

- `browser-profile-foundation`: identidade, registry, contexto confiável, partições, storage factory, migração inicial e autorização IPC por perfil.

### Modified Capabilities

- Nenhuma.

## Impact

Afeta bootstrap do processo principal, criação de janelas e `BrowserView`s, sessões Electron, runtime de abas/agente, preload/IPC e stores persistentes. Depende de `restore-browser-security-boundaries`; deve ser aplicado antes de qualquer change que persista ou consulte dados por perfil, inclusive `add-browser-profiles-default-settings`.
