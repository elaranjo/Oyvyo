## Why

O Aether já possui o ciclo básico de abas e navegação, mas ainda não oferece o conjunto de operações que torna uma sessão grande administrável: menu contextual, duplicação, fixação, mute, grupos, busca de abas, ações em lote, transferência entre janelas e uma política segura para a última aba. Parte desse escopo existe apenas como planejamento incompleto em `improve-tab-productivity`, enquanto os contratos atuais ainda assumem uma coleção global ligada à janela principal.

Esta change consolida a evolução completa de navegação e manipulação de abas em um único contrato implementável, com persistência versionada, isolamento por perfil/partição, compatibilidade com abas privadas e sincronização obrigatória do alvo CDP do agente. O objetivo é que operações humanas, atalhos, restauração de sessão e automação observem sempre um estado válido e verificável.

## What Changes

- Substituir a representação plana/global de abas por coleções ordenadas por janela, com identidade estável, ownership de `ProfileContext`, ordem, seleção ativa e projeção atômica para renderer, sessão e agente.
- Adicionar operações unitárias e contextuais: duplicar aba, fixar/desafixar, silenciar/reativar, fechar, fechar outras, fechar à direita, mover dentro da janela e mover para outra janela quando o contexto for compatível.
- Adicionar seleção múltipla e operações em lote com validação completa antes da mutação, resultado por alvo e compensação ou snapshot autoritativo em caso de falha parcial.
- Adicionar grupos locais com nome, cor validada, ordem, associação de abas, recolhimento/expansão e remoção automática de grupos vazios.
- Adicionar busca/alternância de abas abertas por título, URL, janela, grupo, recência e estado de áudio, com operação integral por teclado e fechamento sem perda de foco.
- Adicionar indicador de audibilidade e mute por aba, mantendo um único owner de `MediaState` no domínio de tabs e separando áudio transitório de mute persistível.
- Melhorar a barra para conjuntos grandes: região de fixadas, overflow/rolagem, preservação da aba ativa visível, alvos mínimos, foco acessível e recalculo responsivo sem reordenar estado.
- Definir a semântica de abertura em primeiro/segundo plano para links, `window.open`, atalhos e duplicação, sem roubar foco quando a origem solicitar uma aba de fundo.
- Definir o comportamento de fechamento da última aba por preferência de perfil: criar nova aba interna ou fechar somente a janela, sem deixar uma janela vazia e sem afetar outras janelas.
- Expandir a pilha/lista de abas e janelas fechadas recentemente, incluindo restauração de posição, grupo e janela quando seguro, sem persistir contexto privado ou credenciais.
- Adicionar a operação de salvar todas as abas selecionadas ou de uma janela em uma pasta de favoritos, com URLs canônicas, ordem preservada, confirmação explícita e isolamento por perfil.
- Estender o snapshot de sessão com migração versionada para pin, mute, grupos, ordem, janela, seleção e hints de restauração; excluir `audible`, loading, BrowserView, mensagens, handles e estado do agente.
- Garantir que todas as operações de aba atualizem o BrowserManager/CDP antes de publicar conclusão, rejeitem comandos para abas destruídas e não deixem ponteiros para targets antigos.
- Reforçar limites de segurança: nenhuma operação cruza `ProfileContext` ou partição privada, o renderer não fornece IDs de partição/caminhos como autoridade e links/URLs são validados pelos mesmos limites da omnibox.
- Substituir ou marcar como supersedido o escopo funcional de `improve-tab-productivity`, sem editar ou apagar seus artefatos nesta change.
- Criar testes unitários, IPC, integração, restauração, multi-janela, privacidade, acessibilidade, concorrência e E2E com falhas de BrowserView/CDP, além de validação OpenSpec e verificações de build.

## Capabilities

### New Capabilities

- `tab-productivity`: operações contextuais, multi-seleção, fixação, mute, grupos, busca, overflow, foco acessível e políticas de fechamento.

### Modified Capabilities

- `tab-management`: tornar estado, eventos, operações, janelas e publicação atômicos; incluir duplicação, movimento, abertura em segundo plano, última aba e metadados avançados.
- `omnibox-navigation`: resolver abertura em aba/janela ativa ou de fundo, preservar edição durante troca de contexto e compartilhar comandos de navegação sem dupla execução.
- `session-recovery`: persistir e migrar organização de abas, grupos, fixação, mute, janela e lista de abas/janelas fechadas com exclusões de privacidade.
- `browser-default-settings`: adicionar preferências de última aba, abertura de links em primeiro/segundo plano, layout/overflow e limites de lista fechada sem duplicar ownership de sessão.
- `bookmark-management`: permitir captura em lote das abas para uma pasta de favoritos sem misturar perfis, persistir credenciais ou substituir o contrato existente de favoritos.
- `browser-profiles`: garantir que cada coleção de abas pertence a uma janela/perfil e que transferências entre janelas só ocorram dentro dos limites de contexto autorizados.
- `browser-connection`: manter o target CDP e o BrowserManager consistentes durante ativação, lote, transferência, fechamento, restauração e falhas de BrowserView.
- `browser-security-hardening`: preservar isolamento de origem, partição, privacidade e validação de URLs durante criação, duplicação, popup, movimento, restauração e operações em lote.

## Impact

- **Runtime principal:** `src/main/tabs.ts`, `src/main/ipc.ts`, `src/main.ts`, registro de janelas/perfis e integração com `BrowserManager`/sessão.
- **Contratos IPC/preload:** novos comandos e eventos versionados para snapshots, transações, busca, grupos, áudio, janelas e resultados parciais; payloads serão validados no processo principal.
- **Renderer:** `src/ui/TabBar.tsx`, `src/ui/App.tsx`, estilos, menus contextuais, seletor de abas, grupos, foco/teclado e estados de erro/indisponibilidade.
- **Sessão e settings:** serializers/stores de sessão, migrações, política de startup/última aba e armazenamento profile-scoped.
- **Segurança:** validação de `ProfileContext`, partições comuns/privadas, URLs restauráveis, credenciais embutidas, popups e ações de conteúdo web.
- **Agente:** retargeting, detach/attach e verificação de efeito após qualquer mudança de aba, janela ou BrowserView; operações incompatíveis com execução ativa devem ser rejeitadas ou serializadas.
- **Compatibilidade:** snapshots antigos serão migrados para abas não fixadas, não silenciadas e sem grupo; APIs básicas existentes devem continuar funcionando enquanto os novos contratos são introduzidos.
- **Dependências e sequência:** a implementação deve reconciliar os artefatos ainda abertos de `improve-tab-productivity`, `add-reading-translation-media-tools`, `improve-browser-accessibility-responsive-ux` e `add-browser-history-session-recovery` antes de declarar prontidão de produção.
