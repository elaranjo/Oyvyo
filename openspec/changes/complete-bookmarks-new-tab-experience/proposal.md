## Why

Favoritos possuem armazenamento e utilitários, mas o usuário não consegue salvar a página atual nem gerenciar pastas pela interface. A nova aba também é apenas uma navegação fixa ao Google, sem oferecer um ponto de partida próprio do produto.

## What Changes

- Adicionar estrela na omnibox para criar, editar e remover o favorito da página atual.
- Criar gerenciador de favoritos com pesquisa, pastas hierárquicas, reordenação, edição, importação e exportação.
- Mover persistência de favoritos para um store versionado por `ProfileContext` no main process, com migração idempotente do `localStorage` atual para o perfil inicial correto.
- Atualizar a barra em tempo real e oferecer overflow acessível, drag-and-drop e operações de contexto.
- Criar página de nova aba interna com pesquisa, atalhos fixados/recentes e personalização mínima.
- Remover os favoritos artificiais de teste da experiência de produção.

## Capabilities

### New Capabilities

- `bookmark-management`: CRUD, organização, importação/exportação, migração e UI de favoritos.
- `new-tab-experience`: página interna de nova aba, atalhos e preferências de conteúdo.

### Modified Capabilities

- `browser-import`: integrar a importação ao store de favoritos com relatório e deduplicação consistentes.
- `tab-management`: usar a nova aba interna como destino padrão sem quebrar criação/restauração de abas.

## Impact

Afeta `BookmarkManager`, `BookmarkBar`, `SettingsPanel`, omnibox, criação de abas, preload/IPC e assets internos. Deve coordenar com o histórico para itens recentes e com o upgrade da omnibox para a ação de estrela.

## Dependencies

- **Required — `add-browser-profiles-default-settings`**: fornece `ProfileContext`, namespace/fábrica de stores e resolução confiável do perfil a partir da janela/remetente.
- **Required — `upgrade-omnibox-navigation-experience`**: fornece o estado confirmado da URL, a integração da estrela e o contrato de pesquisa usado pela nova aba.
- **Required — `internal-page-registry`**: é o único owner do scheme/router e isolamento de páginas internas; esta change registra a página de nova aba e seu preload mínimo.
- **Optional/degraded — `add-browser-history-session-recovery`**: fornece recentes e restauração; a nova aba funciona sem a seção de recentes.
