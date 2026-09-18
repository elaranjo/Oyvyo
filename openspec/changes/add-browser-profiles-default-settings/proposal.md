## Why

Com a identidade e o isolamento fornecidos por `establish-browser-profile-foundation`, ainda falta a experiência de administrar perfis e definir preferências básicas de navegação. Esta change transforma a foundation em produto sem reimplementar registry, partições, migração ou storage.

## What Changes

- Consumir a foundation para permitir criar, renomear, alternar e excluir perfis com confirmação e proteção ao perfil em uso.
- Tornar esta change owner canônica da política de startup: `new-tab`, `home-pages[]` ou `restore`.
- Tornar esta change owner canônica do catálogo/configuração do motor de busca e das preferências de destino/confirmar download.
- Adicionar configurações de fontes, zoom padrão e navegador padrão.
- Exibir seletor de perfil e impedir vazamento de dados entre janelas de perfis diferentes.
- Publicar contratos de preferência que omnibox, sessão, nova aba e downloads podem consumir posteriormente, sem exigir que essas features estejam implementadas para concluir esta change.

## Capabilities

### New Capabilities

- `browser-profiles`: administração e seleção visível de perfis construídas sobre a profile foundation.
- `browser-default-settings`: ownership de startup, páginas iniciais, busca, preferências de downloads, aparência e integração com o sistema.

### Modified Capabilities

- Nenhuma.

## Impact

Afeta UI de perfis/settings, bootstrap de startup e contratos consumidores. Depende de `restore-browser-security-boundaries` e `establish-browser-profile-foundation`. Não depende de `upgrade-omnibox-navigation-experience`, `add-web-download-management`, `complete-bookmarks-new-tab-experience` ou `add-browser-history-session-recovery` para concluir; essas changes consomem preferências quando presentes.
