## Why

A barra de abas funcional já existe, porém perde eficiência com muitas páginas e oferece somente criar, selecionar, reordenar e fechar. Recursos de organização e controle de mídia são necessários para sessões reais de trabalho.

## What Changes

- Adicionar menu contextual com duplicar, fixar/desafixar, silenciar, fechar outras, fechar à direita e mover.
- Manter ownership único do estado básico de áudio/mute por aba e publicar um contrato revisionado `MediaState` que ferramentas de mídia posteriores possam consumir e estender sem criar outro owner.
- Criar busca/listagem de abas abertas com alternância por teclado.
- Implementar grupos locais com nome, cor, colapso, reordenação e persistência de sessão.
- Melhorar overflow para dezenas de abas, preservando a aba ativa visível.
- Definir comportamento consistente ao fechar a última aba e em múltiplas janelas.

## Capabilities

### New Capabilities

- `tab-productivity`: fixação, áudio, menus, busca, grupos, overflow e operações em lote.

### Modified Capabilities

- `tab-management`: ampliar o modelo de estado, eventos e persistência necessários às operações avançadas.

## Impact

Afeta `BrowserTab`, `tabs.ts`, `TabBar`, eventos de mídia, menus e persistência de sessão. Deve ser aplicado depois de `add-browser-history-session-recovery` para evitar dois formatos temporários de estado.

## Dependencies

- **Required — `add-browser-history-session-recovery`**: é o owner do formato de sessão estendido por ordem, grupos, pin e mute.
- **Required — `add-browser-profiles-default-settings`**: fornece `ProfileContext` e ownership de janela usados pelas coleções multiwindow.
- **Integration contract — `add-reading-translation-media-tools`**: consome o `MediaState` básico desta change para PiP e controles avançados; não redefine audibilidade ou mute.
- **Integration contract — `complete-bookmarks-new-tab-experience`**: fornece a página interna usada quando a política de fechamento mantém uma janela aberta.
