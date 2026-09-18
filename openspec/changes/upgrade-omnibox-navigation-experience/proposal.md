## Why

A barra de endereço atual apenas distingue URL de texto e envia buscas para o Google, sem sugestões, estado de segurança, atalhos padrão ou feedback robusto de navegação. A omnibox é o principal ponto de entrada do navegador e precisa reunir navegação, recuperação e confiança.

## What Changes

- Implementar modelo de omnibox com estados de edição, navegação confirmada, seleção e autocomplete.
- Combinar sugestões de histórico, favoritos, abas abertas e busca, com ranking determinístico e navegação por teclado.
- Consumir o motor de busca efetivo do perfil a partir de `browser-default-settings` e validar novamente seu template no limite da navegação, sem criar um segundo schema ou store de preferências.
- Implementar `Ctrl/Cmd+L`, reload/stop, home e atalhos de navegação sem conflito entre renderer e conteúdo web.
- Refletir `canGoBack`, `canGoForward`, loading, URL final, redirects e segurança da origem.
- Exibir estados de erro/offline/TLS acionáveis e impedir que falhas de navegação pareçam páginas carregadas.

## Capabilities

### New Capabilities

- `omnibox-navigation`: entrada, sugestões, ranking, motores de busca, atalhos e estados de navegação/erro.

### Modified Capabilities

- `tab-management`: publicar estado navegacional completo da aba ativa sem sobrescrever texto que o usuário está editando.

## Impact

Afeta `NativeBrowserView`, eventos em `tabs.ts`, preload/IPC, configurações, histórico/favoritos e páginas internas de erro. Sugestões de histórico dependem de `add-browser-history-session-recovery`; sinais de TLS dependem do hardening.

## Dependencies

- **Required — `add-browser-profiles-default-settings`**: `browser-profiles` fornece o `ProfileContext` confiável e `browser-default-settings` é o único owner do schema, validação primária e persistência do motor de busca e da home.
- **Required — `internal-page-registry`**: fornece registro, resolução e isolamento comuns para a página interna de erro; esta change registra apenas seu descriptor/route, sem criar outro scheme router.
- **Required — `restore-browser-security-boundaries`**: fornece sinais confiáveis de TLS/origem e a fábrica segura usada pela página interna.
- **Optional/degraded — `add-browser-history-session-recovery` e bookmark store**: enriquecem sugestões locais; sua ausência não impede URL, tabs abertas ou pesquisa.
