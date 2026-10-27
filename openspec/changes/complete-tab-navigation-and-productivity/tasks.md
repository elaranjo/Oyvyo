## 1. Reconciliação de contratos e preparação

- [x] 1.1 Ler e reconciliar `improve-tab-productivity`, `add-reading-translation-media-tools`, `improve-browser-accessibility-responsive-ux` e `add-browser-history-session-recovery`; verificar em uma matriz documentada qual change é owner de cada campo e que não existem dois owners de sessão, mídia ou janela.
- [x] 1.2 Fixar versões dos contratos de snapshot, IPC, `MediaState` e sessão, incluindo compatibilidade com os canais básicos existentes; verificar com testes de contrato que clientes antigos continuam recebendo criação, troca, fechamento, reorder e reopen válidos.
- [x] 1.3 Definir fixtures de duas janelas, dois perfis, partição privada, agente ocupado, popup e target CDP destruído; verificar que os fixtures não contêm credenciais ou URLs privadas em artefatos persistidos.
- [x] 1.4 Criar uma matriz de invariantes e códigos de erro (ownership único, active válido, pin boundary, grupo no mesmo window, revisão e privacidade); verificar que cada invariante tem pelo menos um teste que falha antes da implementação correspondente.

## 2. Modelo de domínio e projeções

- [x] 2.1 Criar os records separados de runtime, metadados de aba e coleção de janela, incluindo `documentGeneration`, `revision`, `lastAccessed`, pin, grupo, mute e estado de erro; verificar por typecheck e teste de serialização que nenhum objeto Electron entra no modelo durável.
- [x] 2.2 Implementar validators para aba, janela, grupo, ordem, cor, activation mode e revisão; verificar que entradas ausentes, duplicadas, fora de janela ou com tipos inválidos retornam erros estáveis.
- [x] 2.3 Implementar registry de tabs por ID e coleções ordenadas por janela/profile/partition; verificar que criar, registrar, transferir e remover mantém exatamente uma owner ou produz falha sem mutação.
- [x] 2.4 Implementar projector único para snapshot completo e deltas de tab/media/loading; verificar que lista inicial, evento incremental e serializer produzem os mesmos campos para a mesma revisão.
- [x] 2.5 Implementar revisões monotônicas por coleção, janela e documento; verificar que comandos com `expectedRevision` antigo são rejeitados sem alterar a seleção ou ordem atuais.
- [x] 2.6 Preservar os campos legados de URL, título, favicon, loading, navigation snapshot e active ID; verificar executando as suítes atuais de tabs e navegação sem alterar seus resultados observáveis.

## 3. Transações e operações básicas

- [x] 3.1 Implementar o ciclo `validate -> prepare -> commit -> publish` com resultado estruturado e rollback/snapshot autoritativo; verificar com falha injetada antes do commit que renderer e store não observam estado parcial.
- [x] 3.2 Migrar create, switch, close, reorder, next, previous, index e reopen para a facade transacional mantendo os IPCs atuais; verificar com testes de preload e IPC que payload inválido nunca alcança uma mutação.
- [x] 3.3 Implementar seleção determinística da aba sobrevivente e delegação da política de última aba; verificar com fechamento da ativa em coleção vazia, não vazia e multi-janela que não existe janela vazia inesperada.
- [x] 3.4 Implementar duplicação ao lado da origem com nova BrowserView, histórico independente e `openerTabId`; verificar navegando a cópia que histórico, mensagens, mute e futuras navegações da origem não são compartilhados.
- [x] 3.5 Implementar close-others e close-right com filtros por janela, pin e grupo; verificar com ordem mista e aba ativa que somente alvos elegíveis são fechados e o resultado lista sobreviventes reais.
- [x] 3.6 Integrar cancelamento/diálogo de `beforeunload` ao resultado de lote; verificar que cancelamento não é reportado como sucesso total e que a coleção publicada corresponde exatamente às abas que fecharam.
- [x] 3.7 Implementar seleção múltipla de abas, intervalos e ações coletivas; verificar por testes de domínio que seleção não altera active tab e que uma lista parcialmente inválida é rejeitada ou relatada sem mutação silenciosa.
- [x] 3.8 Substituir rebuild direto do `Map` por reorder transacional; verificar com operações concorrentes de reorder/close que não há IDs duplicados, perda de abas ou active ID inexistente.

## 4. Intenção de abertura e navegação

- [x] 4.1 Adicionar ao comando de criação `openerTabId`, `activation`, `targetWindowId` e destino sanitizado; verificar que primeiro plano, segundo plano e janela explícita têm resultados distintos e determinísticos.
- [x] 4.2 Adaptar `window.open`, `target=_blank` e popups não dimensionados para abrir em aba foreground/background conforme a intenção; verificar com fixture web que aba de fundo não chama switch nem muda o target CDP.
- [x] 4.3 Corrigir o menu contextual de links, imagens e pesquisas para distinguir “nova aba” de “aba de fundo”; verificar que ambas criam uma aba segura e que somente a primeira altera a seleção.
- [x] 4.4 Integrar omnibox, sugestões de aba aberta e nova aba interna à facade de criação/ativação; verificar que selecionar uma aba existente não cria duplicata e que pesquisa em background preserva a edição/aba ativa.
- [x] 4.5 Implementar alternância por uso recente e fallback por ordem visual conforme settings; verificar com sequência de ativações que `Ctrl/Cmd+Tab` usa MRU somente quando habilitado.
- [x] 4.6 Garantir idempotência de Enter, atalhos e eventos capturados no conteúdo web; verificar com spies que cada intenção gera no máximo uma navegação/troca/abertura.
- [x] 4.7 Expor erros de destino inválido, janela indisponível, revisão obsoleta e navegação falha na omnibox/UI; verificar que não há URL ou aba fantasma após cada erro.

## 5. Fixação, áudio e menus contextuais

- [x] 5.1 Implementar pin/unpin, região compacta e reorder através da fronteira de fixadas; verificar que fixadas precedem comuns, mantêm conteúdo e não entram em grupos ordinários.
- [x] 5.2 Implementar proteção de fechamento simples para fixadas e opção explícita de incluir fixadas em lotes; verificar a matriz de menu que cada ação habilitada fecha exatamente o conjunto esperado.
- [x] 5.3 Observar eventos nativos de áudio, criar `MediaState` revisionado e incrementar `documentGeneration` em navegação; verificar com sequência fora de ordem que eventos antigos são ignorados.
- [x] 5.4 Implementar mute/unmute real no `webContents` sem ativar a aba; verificar com aba de fundo que o botão altera mute, mantém seleção e publica apenas a revisão correta.
- [x] 5.5 Expor assinatura somente leitura de `MediaState` para consumidores de mídia e rotear comandos de mute ao owner de tabs; verificar com consumer fake que nenhuma capability consegue escrever `audible` ou `muted` diretamente.
- [x] 5.6 Construir menu contextual completo (duplicar, pin, mute, fechar, fechar outras, fechar à direita, mover, salvar abas e abrir janela); verificar enablement e códigos de erro para cada estado de aba.

## 6. Grupos, busca e overflow

- [x] 6.1 Implementar records de grupo com nome, token de cor, collapsed e membros ordenados; verificar schema para nomes vazios, cor inválida, membros duplicados e aba de outra janela.
- [x] 6.2 Implementar criar, renomear, recolorir, adicionar, remover e reordenar grupo como transações; verificar que BrowserViews e histórico das abas não recarregam durante a mutação.
- [x] 6.3 Implementar collapse/expand e remoção automática de grupos vazios; verificar que grupo ativo recolhido mantém indicação e que a última aba removida não deixa cabeçalho órfão.
- [x] 6.4 Construir cabeçalhos, drag-and-drop, foco e comandos de teclado para grupos; verificar com testes de componente que a ordem visual e a ordem autoritativa permanecem iguais.
- [x] 6.5 Criar índice principal read-only com janela, grupo, título, URL sanitizada, pin, áudio e recência; verificar atualizações, remoções e reinicialização sem duplicar entradas.
- [x] 6.6 Implementar API de busca limitada, ranking determinístico e revisão esperada; verificar fixtures multi-janela com correspondência exata, parcial, título, URL e resultado obsoleto.
- [x] 6.7 Construir seletor de abas acessível com ativar, fechar e navegar apenas por teclado; verificar que ativar outra janela focaliza a janela correta e que fechar preserva foco válido.
- [x] 6.8 Implementar overflow/rolagem com largura mínima, região de fixadas e `ensureVisible`; verificar com dezenas de abas e resize que todas continuam alcançáveis e a aba ativa fica visível.

## 7. Sessão, restauração e abas fechadas

- [x] 7.1 Estender o schema de sessão com janela, ordem, pin, mute, grupos, collapse, recência e versão; verificar validator e serializer que credenciais, runtime, loading e audible não são persistidos.
- [x] 7.2 Implementar migração de snapshots antigos para defaults não fixados, não silenciados e sem grupo; verificar fixtures de cada versão, incluindo registros parcialmente corrompidos, sem duplicar ou perder abas válidas.
- [x] 7.3 Tornar snapshots multi-janela transacionais e manter debounce/flush existentes; verificar interrupção durante escrita que o último snapshot completo continua restaurável.
- [x] 7.4 Restaurar organização, active tab, mute e janela sem restaurar atividade de áudio; verificar após restart que a aba silenciada continua muda e `audible` começa falso.
- [x] 7.5 Implementar lista persistente de abas e janelas fechadas com posição, grupo compatível e limite configurável; verificar reopen único, reopen composto, descarte por limite e ordem LIFO/FIFO definida.
- [x] 7.6 Excluir da sessão, recentes e diagnósticos URLs internas proibidas, userinfo, tokens, partições privadas e dados de outros perfis; verificar com fixtures de sanitização e limpeza de histórico.
- [x] 7.7 Implementar settings profile-scoped de última aba, abertura foreground/background, MRU, overflow e limite de fechadas; verificar validação de enum/limites e isolamento entre perfis.
- [x] 7.8 Implementar UI de settings e feedback de fallback para política inválida; verificar que nova aba interna é usada no modo seguro e nenhuma preferência inválida é confirmada como salva.

## 8. Perfis, janelas e segurança

- [x] 8.1 Fazer o registry derivar ownership sempre do `windowContextRegistry`/ProfileContext confiável; verificar que o renderer não consegue escolher profile, partition ou window de outra coleção.
- [x] 8.2 Implementar adapter de transferência entre janelas do mesmo perfil com ownership único e fallback de recriação; verificar sucesso, janela fechada no meio e falha de reparenting sem duplicar ou perder a aba.
- [x] 8.3 Bloquear transferência, busca, persistência e reabertura entre perfil comum/privado ou entre perfis diferentes; verificar que erros não revelam existência, URL, título ou grupo do alvo.
- [x] 8.4 Validar payloads de todos os novos IPCs no processo principal, incluindo IDs, revisões, URLs, grupos, seleção e operações em lote; verificar fuzz/fixtures de payload adulterado sem mutação.
- [x] 8.5 Integrar ações pendentes de autenticação/permissão/certificado ao guard de fechamento, duplicação e movimento; verificar que uma ação sensível não é destruída silenciosamente antes da decisão exigida.
- [x] 8.6 Verificar que duplicação e transferência mantêm sandbox, SOP, TLS, permissions e ausência de handles privilegiados; verificar com testes de segurança de novas BrowserViews/popups.

## 9. Salvar abas em favoritos

- [x] 9.1 Adicionar ao serviço de bookmarks uma operação transacional para salvar abas selecionadas ou da janela em uma pasta, recebendo somente URLs/títulos sanitizados; verificar que a ordem e o perfil são preservados.
- [x] 9.2 Expor comando/context menu/UI para salvar abas em lote com confirmação, contagens e omissões; verificar que nenhuma aba é fechada, ativada ou alterada como efeito colateral.
- [x] 9.3 Cobrir página interna, erro, privada, URL com credencial, duplicata e falha de persistência; verificar que não há segredo gravado e que falha parcial não é apresentada como sucesso total.

## 10. BrowserManager e agente

- [x] 10.1 Implementar coordinator único de retargeting CDP para ativação, fechamento, movimento, restauração e falha de BrowserView; verificar que detach/attach ocorre antes do evento de sucesso.
- [x] 10.2 Rejeitar comandos com `tabId`, `windowId`, target ou revisão obsoleta; verificar que comando preparado antes de close/transfer não cai em outra aba por substituição implícita.
- [x] 10.3 Aplicar o guard de agente ocupado a todas as novas operações destrutivas/transferências, inclusive chamadas diretas por IPC; verificar que UI bloqueada não pode ser contornada pelo preload.
- [x] 10.4 Tratar Target destruído e falha de attach com erro CDP visível, snapshot completo e seleção reconciliada; verificar recuperação após destruir a aba controlada.
- [x] 10.5 Integrar o contrato de `MediaState` e operações avançadas a consumidores futuros sem permitir que reading/PiP redefina mute/audible; verificar com contract test de assinatura e comando.

## 11. Testes de integração e aceitação

- [x] 11.1 Criar testes unitários para validators, reducer/transactions, invariantes, ranking, MRU e migrações; verificar cobertura dos casos de erro e rollback, não somente caminhos felizes.
- [x] 11.2 Atualizar testes de preload, IPC e eventos para todos os novos canais e wrappers legados; verificar respostas estruturadas, revisão, códigos de erro e ausência de payload privilegiado.
- [x] 11.3 Criar testes de sessão para restart, crash recovery, multi-janela, lista fechada e política da última aba; verificar estado restaurado, seleção e ausência de duplicação.
- [x] 11.4 Criar testes de privacidade/perfil para comum, privado, perfis distintos, URLs com credenciais e limpeza de histórico; verificar que nenhum dado cruza store, índice ou diagnóstico.
- [x] 11.5 Criar testes de UI/acessibilidade para menus, grupos, multi-seleção, busca, foco, overflow, resize e leitores de tela; verificar operação completa sem mouse e targets mínimos.
- [x] 11.6 Criar E2E com dezenas de abas, pin, áudio, grupos, busca, batch close, duplicação, foreground/background, bookmarks, restart e move entre janelas; verificar efeitos visíveis e snapshot/CDP finais.
- [x] 11.7 Criar testes de falha injetada para BrowserView, `beforeunload`, persistência, attach CDP e renderer desconectado; verificar compensação, snapshot autoritativo e mensagem de erro acionável.

## 12. Migração, validação e entrega

- [x] 12.1 Migrar todos os callers de mutação direta/rebuild do `Map` para a facade transacional; verificar por busca estática que não restam caminhos que alterem ordem ou active ID sem revisão.
- [x] 12.2 Preservar compatibilidade com as suítes existentes de navigation, history, bookmarks, profiles, security, session e agent; verificar que todas passam após ativar a nova autoridade.
- [x] 12.3 Executar `npm run typecheck`, `npm run lint` e `npm test`; verificar exit code zero e registrar qualquer suíte adicional necessária para o novo domínio.
- [x] 12.4 Executar build completo (`npm run build`), smoke browser e smoke sidecar pertinentes; verificar que recursos empacotados e preload não expõem canais novos indevidos.
- [x] 12.5 Executar `openspec validate complete-tab-navigation-and-productivity --strict`; verificar que todos os artifacts, capabilities, cenários e referências de delta são aceitos.
- [x] 12.6 Executar teste de aceitação manual/E2E final em ambiente limpo com perfis comum/privado e múltiplas janelas; verificar visualmente barra, foco, menus, overflow, restauração e target CDP.
- [x] 12.7 Documentar a ordem de rollout, flags de fallback e rollback; verificar que leitores ignoram campos novos, o modo básico continua utilizável e `improve-tab-productivity` pode ser marcado como superseded sem apagar histórico.
