## Context

A interface React usa componentes próprios (`TabBar`, `BookmarkBar`, inputs, settings e painel) e parte dos widgets é composta por `div`s clicáveis ou interações de pointer. O layout calcula largura do painel e altura da toolbar para posicionar `BrowserView`s, portanto responsividade visual e bounds nativos precisam mudar de forma coordenada. O estado busy do agente hoje pode bloquear superfícies amplas. Veja `proposal.md` e `specs/`.

## Goals / Non-Goals

**Goals:**

- Definir primitivas reutilizáveis de foco, keyboard interaction, anúncios e overlays.
- Fazer responsividade ser uma máquina de layout explícita compartilhada entre UI e processo principal.
- Oferecer equivalência funcional entre pointer, teclado e touch para fluxos centrais.
- Reduzir o bloqueio do agente a capacidades conflitantes e manter interrupção universal.

**Non-Goals:**

- Certificação formal completa em uma norma específica nesta mudança.
- Substituir o design visual ou reescrever toda a UI em outro framework.
- Tornar o conteúdo arbitrário da web acessível; o escopo é a chrome e páginas internas do navegador.
- Criar layout para dispositivos móveis nativos.

## Decisions

### Construir widgets conforme padrões ARIA, preferindo elementos nativos

Botões, inputs e selects usarão elementos nativos sempre que possível. Widgets compostos — tablist, menus, dialogs e separators — terão controllers compartilhados para roving tabindex, orientação, typeahead, Escape e restauração de foco. Semântica não será adicionada isoladamente sem implementar o comportamento de teclado correspondente.

Alternativa considerada: adicionar apenas `role` e `aria-label` é rápido, mas anuncia promessas de interação que os componentes não cumprem.

### Centralizar foco e anúncios em infraestrutura pequena

Um gerenciador de foco registrará origem de dialogs/menus, alvos de fallback e transições entre layouts. Uma região de status educada receberá eventos deduplicados; alertas serão reservados para erros que exigem atenção. Eventos carregarão chave e prioridade para evitar repetição de progresso.

Alternativa considerada: regiões live por componente geram anúncios concorrentes e difíceis de testar.

### Modelar reordenação como operação abstrata compartilhada

Drag-and-drop e teclado chamarão as mesmas operações `begin`, `move`, `commit` e `cancel` sobre IDs estáveis. O modo de teclado manterá snapshot para cancelamento e anunciará posição. Isso vale para abas e favoritos, eliminando divergência entre mecanismos.

### Usar modos de layout derivados de capacidade, não device sniffing

O renderer calculará `wide`, `compact` ou `constrained` a partir do espaço real, escala e conteúdo mínimo. O modo determina toolbar, overflow e apresentação do painel. Pointer coarse e preferências do sistema ajustam targets e movimento, mas não escolhem sozinhos o layout.

Alternativa considerada: breakpoints CSS isolados são insuficientes porque o processo principal também precisa dos bounds corretos do `BrowserView`.

### Enviar um snapshot versionado de layout ao processo principal

Após estabilização de cada transição, a UI enviará toolbar height, painel efetivo, modo/overlay e viewport disponível como um snapshot monotônico. O processo principal aplica bounds somente se a versão for atual. Enquanto um overlay modal cobre conteúdo web, a view será ocultada ou tornada não interativa conforme necessário para evitar que conteúdo nativo fique acima ou receba cliques.

Alternativa considerada: continuar enviando apenas largura/altura permite estados intermediários inconsistentes e não representa overlays.

### Implementar overflow por prioridade explícita

Ações terão prioridade e variante compacta definidas, em vez de depender de clipping. Navegação, omnibox e interrupção do agente são fixas; ações secundárias migram para menu que mantém nome, estado, atalho e disponibilidade. O controle que abre overflow gerencia foco quando itens entram ou saem durante resize.

### Substituir `isBusy` global por matriz de capacidades

O runtime do agente publicará estado e locks concretos, como mutação da aba alvo, troca do target ou fechamento da janela. Componentes consultam o lock da ação, mantendo leitura, settings seguros e interrupção disponíveis. A mensagem de indisponibilidade referencia o conflito e oferece abortar quando aplicável.

Alternativa considerada: liberar todos os controles cria corridas; manter um booleano global sacrifica controle humano e acessibilidade sem necessidade.

### Verificar em três camadas

Testes unitários cobrirão reducers de foco/reordenação/layout; testes de integração validarão semântica e teclado em DOM; cenários E2E verificarão tab order, zoom, high contrast/reduced motion e sincronização de bounds com janelas reais. Regressão visual cobrirá combinações de largura e escala, não substituirá asserções semânticas.

### A11Y-SURFACES-v1 fecha as superfícies anteriores

`accessibility-matrix.md` é manifesto versionado consumido pelo gate de CI. Cada feature anterior registra surfaces/states e fixture IDs; o runner expande cada row na combinação declarada de viewport, escala, input e preferências. DOM, accessibility tree, keyboard E2E e visual evidence carregam o mesmo ID. Gaps são blockers rastreáveis, não aprovação informal.

Alternativa considerada: uma auditoria manual final é rápida, mas não reproduz regressões nem impede que features adicionadas depois escapem da cobertura.

## Risks / Trade-offs

- [ARIA incorreta piora a experiência assistiva] → Testar árvore de acessibilidade e padrões completos, não apenas presença de atributos.
- [Resize produz loops entre medidas e bounds] → Separar leitura/escrita, aplicar debounce curto e snapshots monotônicos.
- [Overlay React disputa z-order com BrowserView nativo] → Ocultar/desabilitar a view durante overlays que cruzem sua área e testar por plataforma.
- [Roving tabindex conflita com shortcuts existentes] → Centralizar despacho por contexto e respeitar campos editáveis/modificadores de plataforma.
- [Locks granulares deixam corrida não mapeada] → Default seguro para capacidades desconhecidas, telemetria de conflitos sem dados da página e testes concorrentes.
- [Targets maiores reduzem densidade da tabstrip] → Aplicar tamanho adequado por modalidade e fornecer overflow/lista de tabs quando o espaço acabar.

## Migration Plan

1. Adicionar infraestrutura de foco, anúncios e testes de acessibilidade sem mudar visualmente os componentes.
2. Migrar tabstrip, bookmarks, menus, dialogs e separators um widget por vez, mantendo adapters para eventos atuais.
3. Introduzir modos de layout e snapshot versionado; validar bounds antes de habilitar painel overlay.
4. Migrar ações secundárias para overflow e aplicar targets/tokens de contraste.
5. Substituir gradualmente `isBusy` pela matriz de capacidades, mantendo comportamento conservador para ações ainda não classificadas.
6. Remover adapters e bloqueio global após os cenários E2E cobrirem teclado, resize e abortamento.
7. Executar `A11Y-SURFACES-v1` contra todas as changes anteriores e bloquear rollout conjunto enquanto houver row ausente, stale ou critical failure.

Rollback: cada widget e modo responsivo poderá ser desligado por flag, retornando ao layout amplo. A camada de semântica nativa e a ação de interrupção acessível não deverão ser revertidas; locks desconhecidos retornam ao comportamento conservador anterior.
