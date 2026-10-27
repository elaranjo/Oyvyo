## Why

Controles centrais usam elementos sem semântica de widget, operações importantes dependem de mouse e o layout não possui adaptação real a janelas estreitas ou touch. Isso exclui teclado, leitores de tela e cenários comuns de redimensionamento desktop.

## What Changes

- Converter tabstrip, favoritos, menus e selects em padrões ARIA completos com roving tabindex e foco previsível.
- Garantir nomes acessíveis, estados anunciados, ordem de foco, atalhos descobríveis e contraste verificável.
- Tornar reordenação de abas/favoritos e resize do painel operáveis por teclado, sem remover drag-and-drop.
- Introduzir breakpoints para toolbar compacta, overflow de ações e painel do agente em overlay em janelas estreitas.
- Melhorar hit targets, touch/pointer, escala de fonte, high contrast e reduced motion.
- Criar testes de teclado, semântica e regressão visual dos principais estados.
- Refinar controle humano-agente para manter ações de interrupção e leitura disponíveis sem bloquear desnecessariamente toda a navegação.
- Auditar e fechar todas as superfícies entregues pelas changes anteriores por uma matriz versionada, reproduzível e exigida em CI, não apenas os componentes existentes hoje.

## Capabilities

### New Capabilities

- `browser-accessibility`: semântica, teclado, foco, anúncios, contraste e preferências assistivas.
- `responsive-browser-layout`: adaptação da chrome, painel e controles a tamanhos, escala e modalidades de entrada diferentes.

### Modified Capabilities

- `tab-management`: exigir interação de abas por teclado e exposição semântica do estado.
- `ai-control-mode`: preservar interrupção e feedback acessíveis durante execução do agente.

## Impact

Afeta a maioria dos componentes React, `styles.css`, atalhos, estado de bloqueio do agente e testes UI. É gate final das superfícies anteriores: histórico/sessão, permissões, downloads, bookmarks/new-tab, omnibox, ferramentas diárias, tab productivity, perfis/settings, password manager e reader/translation/media devem registrar suas rotas/estados na matriz `A11Y-SURFACES-v1` e satisfazê-la antes do rollout conjunto.
