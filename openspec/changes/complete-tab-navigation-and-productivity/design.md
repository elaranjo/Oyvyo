## Context

O runtime atual mantém `BrowserTab` vivos em um `Map` global, usa a janela principal como ponto de publicação e serializa uma projeção mínima de URL, título, favicon, ordem e seleção. A UI já possui arrasto e alguns atalhos, enquanto a sessão possui serializer/store profile-scoped, mas ainda não existe uma autoridade única para janela, grupos, pin, áudio, seleção múltipla ou operações transacionais. O BrowserManager também precisa acompanhar a aba ativa porque a automação usa o target CDP do `BrowserView` selecionado.

Ver `proposal.md` para a motivação e os deltas em `specs/`. O design preserva os contratos atuais de omnibox, histórico, nova aba, perfil, segurança, favoritos e sessão; ele somente define como as novas operações atravessam esses owners.

## Goals / Non-Goals

**Goals:**

- Criar uma autoridade de domínio capaz de representar várias janelas e coleções ordenadas sem compartilhar runtime Electron em snapshots.
- Executar pin, grupos, mute, duplicação, busca, lotes, movimento e fechamento da última aba com invariantes verificáveis e publicação atômica.
- Manter compatibilidade com os IPCs básicos existentes durante uma migração gradual.
- Persistir apenas metadados restauráveis, migrar snapshots antigos e preservar o isolamento por perfil/partição.
- Integrar a autoridade de tabs com BrowserManager, sessões privadas, bookmarks e consumidores futuros de mídia sem owners duplicados.
- Tornar a UI acessível, determinística e utilizável com dezenas de abas, incluindo teclado, overflow e foco.

**Non-Goals:**

- Sincronização de abas, grupos ou workspaces entre dispositivos.
- Workspaces colaborativos ou compartilhamento remoto de sessões.
- Suspensão automática baseada em memória, descarte heurístico ou restauração de atividade de mídia.
- Compartilhamento de um `webContents` vivo entre janelas ou nova porta de debugging.
- Redefinição do owner de PiP, controles avançados de mídia, histórico de navegação ou políticas de permissões já pertencentes a outras capabilities.

## Decisions

### 1. Separar runtime, metadados e projeções

Cada aba terá uma identidade estável e dois registros relacionados:

```text
TabRuntime
  BrowserView, webContents, popups, debugger binding, agent messages

TabMetadata
  tabId, windowId, profileId, partition, url confirmada, title, favicon,
  order, pinned, groupId, muted, audible transitório, documentGeneration,
  lastAccessed, loading/error snapshot

WindowCollection
  windowId, profile/partition, orderedTabIds, group order, activeTabId,
  MRU, revision, closing policy
```

O serializer nunca recebe `TabRuntime`. Um projector único produz `TabSnapshot` versionado para UI, busca, sessão e BrowserManager, evitando que `tabs-list`, eventos incrementais e sessão tenham campos divergentes.

Alternativa rejeitada: continuar adicionando propriedades a `BrowserTab` e filtrar no momento de persistir. Isso mistura objetos nativos com dados duráveis, dificulta migração e permite vazamento de runtime ou estado privado.

### 2. Janela é a unidade de ordem e ownership

Um registry mantém lookup global por `tabId`, coleções por `windowId` e a associação confiável a `ProfileContext`. A janela atual é apenas a primeira coleção; nenhuma API nova dependerá de `getMainWindow()` como único owner. Uma transferência somente é permitida entre janelas do mesmo perfil e partição compatível.

Mover um `BrowserView` vivo será encapsulado por um adapter. Se a plataforma não permitir reparenting seguro, o adapter recria a view no destino, restaura apenas estado permitido e destrói a origem depois da confirmação, sem manter duas owners para a mesma identidade.

Alternativa rejeitada: manter ordem global e anexar um `windowId` opcional. Fechar à direita, grupos, busca e seleção tornam-se ambíguos, e a ordem global pode misturar perfis.

### 3. Operações usam transações de domínio

Cada comando passa por `validate -> prepare -> commit -> publish`:

1. Resolver remetente, janela, perfil, aba e revisão esperada no processo principal.
2. Calcular estado proposto completo e validar invariantes: IDs únicos, uma owner, pin antes de comuns, grupo no mesmo window, cor/nome válidos, grupo sem membros inválidos e active tab válida.
3. Preparar efeitos runtime reversíveis (BrowserView, popup, mute, attach/detach, fechamento) sem publicar estado otimista.
4. Comitar metadados e efeitos; em falha, compensar ou reconstruir a partir de snapshot autoritativo.
5. Atualizar BrowserManager, persistência agendada e índice; publicar exatamente uma revisão lógica.

O resultado contém `success`, `revision`, seleção final, itens aplicados/recusados e código de erro estável. Lotes não aceitam uma lista parcialmente filtrada silenciosamente.

Alternativa rejeitada: expor primitives de renderer para cada campo. Operações compostas poderiam publicar estado inválido e deixar o target CDP stale.

### 4. Ordenação de fixadas, grupos e overflow é explícita

Cada coleção mantém a sequência de fixadas seguida por uma sequência de grupos e abas sem grupo. Um grupo possui nome, token de cor, collapsed e `orderedMemberIds`; abas fixadas não entram em grupos comuns nesta versão. Arrastar através da fronteira altera pin de modo explícito. Recolher é apenas apresentação: a aba ativa continua viva e o cabeçalho sinaliza sua presença.

A barra reserva largura mínima, rola somente a região comum e possui comando de overflow/busca. A ativação chama `ensureVisible(tabId)` depois de a revisão ser confirmada. O renderer não calcula a ordem autoritativa nem remove membros escondidos por colapso.

Alternativa rejeitada: uma chave numérica combinando pin, grupo e posição. Inserções, migração e validação de fronteiras ficam frágeis.

### 5. Abertura de tabs carrega intenção de ativação

O comando de criação terá `openerTabId`, `activation: foreground|background`, `targetWindowId?` e destino validado. `window.open`/`target=_blank`, omnibox, menu contextual, duplicação e atalho convergem para esse comando. A intenção explícita vence a preferência do perfil; caso contrário, aplica-se a política resolvida de primeiro/segundo plano.

O modo background cria e posiciona a aba, mas não chama `switchToTab`, não muda o target CDP e publica a nova seleção inalterada. O modo foreground seleciona após a BrowserView estar pronta o suficiente para não haver aba fantasma.

### 6. `MediaState` pertence somente ao domínio de tabs

O owner mantém `{tabId, documentGeneration, revision, audible, muted}`. Navegação incrementa `documentGeneration`, eventos nativos carregam geração/revisão e eventos antigos são descartados. `muted` é persistível; `audible` é resetado para falso na restauração e somente eventos reais o alteram. Consumidores de leitura/translation/PiP recebem uma assinatura read-only e roteiam comandos de mute de volta ao owner.

Alternativas rejeitadas: inferir áudio no DOM ou deixar cada capability manter sua cópia. Ambas falham em origens diferentes e criam corridas em navegação/restauração.

### 7. Busca usa índice principal limitado e não persistente

O processo principal mantém um índice derivado por revisão de coleção, com `tabId`, window, grupo, título, URL sanitizada, pin, audibilidade e `lastAccessed`. A consulta é limitada, determinística e não grava texto digitado. O renderer recebe apenas resultados autorizados e executa activate/close por ID com revisão esperada.

A busca não consulta partições privadas a partir de janelas comuns, não divulga caminhos/IDs internos e invalida resultados obsoletos quando uma revisão muda.

### 8. Sessão é o único owner da persistência

O formato de sessão recebe uma seção versionada de produtividade. A migração de versão transforma registros antigos em defaults seguros, valida grupos/ordem/pin e elimina campos privados ou transitórios. A lista de fechadas usa o store existente e passa a suportar entradas de janela, mas não cria outro arquivo.

Snapshots de uma transação multi-janela são serializados como uma unidade por perfil. Escritas continuam debounced para interação normal e são flushadas no shutdown. Leitores antigos ignoram campos desconhecidos; em rollback, leitores novos aceitam ausência de campos e mostram abas sem organização avançada.

### 9. Segurança vem antes da operação

Todo comando resolve o contexto pelo sender/window registry e valida novamente URL, partição, perfil, revisão e permissões. IDs vindos do renderer são apenas referências. Contexto privado nunca entra em store/índice comum. Duplicação e movimento não transferem debugger, handles de popup, credenciais, permissões ou aprovação de certificado.

Links, destinos de restauração e favoritos em lote usam os sanitizers existentes. Uma ação sensível pendente pode bloquear ou exigir confirmação antes de destruir/mover a aba; nenhuma falha de validação cai silenciosamente em contexto default.

### 10. BrowserManager é atualizado no commit, antes do evento final

O coordinator de transação chama uma única rotina de retargeting para ativação, fechamento, transferência e restauração. Ela desanexa o target anterior, anexa o novo target autorizado, invalida comandos com revisão antiga e emite erro visível se o attach falhar. A UI só recebe `success` após essa etapa.

Enquanto uma execução do agente está ativa, operações destrutivas ou de transferência são bloqueadas, confirmadas ou serializadas pelo guard existente. Uma intervenção aprovada pausa, invalida o plano, reobserva e só então retoma.

### 11. IPC versionado e compatível

Os IPCs atuais (`tab-create`, `tab-close`, `tab-switch`, `tab-reorder`, `tab-reopen-closed`, `tab-get-list`) continuam como wrappers de comandos transacionais. Novos canais usam payloads schemas explícitos, `expectedRevision`, `windowId` opcional e respostas estruturadas. O evento de estado completo inclui `schemaVersion`, `revision`, janelas, abas, grupos, active IDs e erros; eventos de mídia e loading são deltas vinculados a `tabId`/generation.

O preload expõe somente operações necessárias; o renderer não recebe `webContents`, partições ou caminhos. Ações indisponíveis devem ser representadas no menu/UI, mas o processo principal repete a validação.

### 12. Favoritos em lote compartilham o owner existente

Salvar todas as abas selecionadas ou de uma janela chama o serviço de bookmarks com uma transação profile-scoped. O serviço recebe somente entradas sanitizadas, preserva ordem e retorna contagens/omissões. Não haverá uma segunda persistência de “sessão de favoritos” nem fechamento das abas como efeito colateral.

### 13. Testes seguem invariantes e efeitos observáveis

Além de unit tests de reducers/validators/migrations, haverá testes de IPC/preload e harness para:

- pin, grupos, multi-seleção, lote, busca, overflow e foco;
- foreground/background, duplicação e movimento entre janelas;
- áudio em background, mute e descarte de eventos obsoletos;
- restore/migração/crash/fechadas, privacidade e limpeza;
- falha de BrowserView, attach CDP, target destruído e agente ocupado;
- salvar abas em favoritos e isolamento entre perfis.

Os E2E verificarão o efeito visível e o estado autoritativo após restart, não apenas retorno IPC `success`.

## Risks / Trade-offs

- [Refatoração do registry global pode quebrar callers legados] → Introduzir facade compatível, migrar chamadas por etapas e manter testes dos IPCs atuais até a remoção final.
- [Reparenting de BrowserView é dependente da plataforma] → Encapsular adapter, validar destino antes, suportar recriação compensada e registrar limitações explícitas.
- [Fechamento em lote pode encontrar `beforeunload` ou cancelamento] → Modelar resultado por aba, parar em cancelamento quando necessário e publicar somente sobreviventes confirmados.
- [Snapshots e índice podem aumentar churn] → Usar revisões, debounce, resultados limitados e deltas de áudio/loading sem copiar conteúdo de páginas.
- [Migração pode encontrar grupos/ordens corrompidos] → Validar cada coleção, aplicar defaults seguros, preservar diagnóstico sanitizado e continuar com abas válidas.
- [Mute e eventos nativos podem chegar fora de ordem] → Usar document generation/revision e rejeitar eventos obsoletos no owner.
- [Nova janela pode pertencer a perfil diferente no momento do comando] → Resolver contexto novamente no commit e recusar transferências cross-profile.
- [Operação humana pode competir com agente] → Guard no main process, revisão esperada, pausa/reobservação e evidência de target antes de retomar.
- [Compatibilidade com artefatos antigos de produtividade] → Tratar `improve-tab-productivity` como fonte de requisitos absorvida, reconciliar nomes/formatos antes do apply e não aplicar dois owners de sessão simultaneamente.

## Migration Plan

1. Congelar os contratos atuais e registrar a versão da nova sessão/estado sem ativar UI avançada.
2. Implementar metadados serializáveis, registry por janela e projector; adaptar o caminho single-window existente.
3. Criar validators, transações, revisão/erro e wrappers IPC compatíveis; migrar criação, seleção, fechamento e reorder.
4. Adicionar migração de sessão, lista de fechadas, políticas de settings e sanitização de bookmarks em lote.
5. Ativar pin, duplicação, mute, abertura background, grupos, multi-seleção, busca e overflow atrás dos mesmos comandos.
6. Integrar retargeting do BrowserManager e gates do agente; habilitar movimento entre janelas somente após os testes de ownership.
7. Executar suites unitárias, integração, E2E, acessibilidade, segurança, build e `openspec validate --strict`.
8. Remover caminhos de `Map` global/reordenação direta depois de todos os consumidores migrarem e registrar a change anterior como superseded quando apropriado.

Rollback: desabilitar somente comandos/UI avançados por capability flag, manter a facade básica e continuar lendo URLs/ordem antigas. O serializer deve ignorar campos novos no fallback, e a restauração deve voltar para abas comuns sem apagar snapshots válidos.

## Open Questions

Nenhuma decisão de contrato ficou pendente. A escolha de detalhes visuais (ícones, tokens de cor e textos) pode ser feita durante a implementação sem alterar os requisitos ou a arquitetura desta change.
