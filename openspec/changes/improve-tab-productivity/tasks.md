## 1. Modelo de domínio e projeções de tabs

- [ ] 1.1 Confirmar como pré-requisitos `ProfileContext`/window ownership, session-recovery e contrato da nova aba; verificar com testes de contrato que toda coleção pertence a um perfil, o serializer aceita a extensão e a policy de última tab resolve uma route interna válida.
- [ ] 1.2 Definir records separados para runtime e metadados serializáveis, incluindo window, pinned, muted, group, order e last-active; verificar com testes de tipo/serialização que objetos Electron e `audible` transitório não entram no estado persistível.
- [ ] 1.3 Definir o contrato básico `MediaState {tabId, documentGeneration, revision, audible, muted}` como ownership exclusivo do domínio de tabs; verificar com contract tests que consumidores só assinam/leem e comandos de mute retornam ao owner.
- [ ] 1.4 Implementar registry por ID e coleções ordenadas por janela com invariantes de ownership, active tab e pinned boundary; verificar com testes unitários que duplicatas, active inexistente e ordem inválida são rejeitados.
- [ ] 1.5 Criar projector único de snapshots revisionados para lista e eventos incrementais; verificar que URL, título, favicon e loading legados continuam idênticos enquanto os novos campos são publicados atomicamente.
- [ ] 1.6 Migrar tabs atuais para a coleção da janela primária sem alterar IPC existente; verificar executando a suíte atual de criação, troca, reorder, close e reopen sem regressão.

## 2. Transações e operações fundamentais

- [ ] 2.1 Após 1.4, implementar mecanismo de transação que calcula, valida e commita nova coleção antes de publicar; verificar com testes de falha pré-commit que nenhum snapshot parcial é observado.
- [ ] 2.2 Implementar seleção determinística de tab sobrevivente e ressincronização do `BrowserManager` após close/move; verificar com testes que CDP, BrowserView e activeTabId sempre apontam ao mesmo alvo.
- [ ] 2.3 Implementar duplicação ao lado da origem com destino igual e runtime independente; verificar navegando a duplicata que histórico e estado futuro da original não mudam.
- [ ] 2.4 Implementar close-others e close-right respeitando janela, pinned e cancelamento de `beforeunload`; verificar com fixtures de ordem mista que somente alvos elegíveis fecham e o resultado descreve sobreviventes reais.
- [ ] 2.5 Implementar move/reorder dentro da janela sobre transações, substituindo rebuild direto do `Map`; verificar com teste de concorrência que ordem, grupos e active tab permanecem consistentes.

## 3. Fixação, áudio e menu contextual

- [ ] 3.1 Após 2.1, implementar pin/unpin e reorder entre regiões com alteração explícita de estado; verificar com testes que fixadas sempre precedem comuns e não entram em grupos ordinários.
- [ ] 3.2 Observar alterações reais de áudio do `webContents`, incrementar `MediaState.revision` e rejeitar generation antiga; verificar com sequência determinística de eventos que início/fim em tab de fundo não troca seleção e evento pré-navegação não regressa estado.
- [ ] 3.3 Implementar mute/unmute real e persistível somente no owner de tabs, sem ativar a tab; verificar com teste de background tab/restore que áudio é silenciado, `muted` permanece e `audible` inicia falso.
- [ ] 3.4 Expor assinatura read-only de `MediaState` para `add-reading-translation-media-tools` e adapter de comandos de mute; verificar com consumer fake que audible/muted não são graváveis e atualizações PiP/session não substituem o estado básico.
- [ ] 3.5 Construir menu contextual com duplicar, pin, mute, closes e move, derivando enablement do domínio; verificar com testes de matriz que ações inaplicáveis não mutam estado.
- [ ] 3.6 Implementar proteção de fechamento simples/em lote para fixadas conforme o spec; verificar que ações comuns preservam fixadas e uma ação explicitamente inclusiva consegue fechá-las.

## 4. Grupos locais

- [ ] 4.1 Após 1.4 e 2.1, definir records de grupo com nome, cor validada, collapse e membros ordenados; verificar com testes de schema para grupo vazio, membership duplicada e tab de outra janela.
- [ ] 4.2 Implementar criar, renomear, recolorir, mover tabs, reordenar e dissolver grupo como transações; verificar com testes que conteúdo/runtime das tabs não recarrega durante mutações.
- [ ] 4.3 Remover automaticamente grupos vazios e preservar ordem relativa dos demais; verificar fechando/movendo a última tab em diferentes posições.
- [ ] 4.4 Construir cabeçalhos, collapse/expand e drag-and-drop acessível na `TabBar`; verificar com testes Playwright de mouse e sequência somente teclado para grupos ativo e inativo.
- [ ] 4.5 Preservar indicação da tab ativa em grupo recolhido; verificar com snapshot de componente e teste de foco que expandir retorna à tab correta.

## 5. Busca, overflow e escalabilidade da barra

- [ ] 5.1 Após 1.5, criar índice global read-only de tabs com janela, grupo, título, URL, last-active, pinned e áudio; verificar com testes que snapshots revisionados atualizam e removem entradas sem duplicação.
- [ ] 5.2 Implementar busca limitada e ranking estável no main process; verificar com fixtures multiwindow que título/URL encontram resultados na ordem determinística esperada.
- [ ] 5.3 Construir popup acessível de busca/listagem com ativar e fechar por teclado; verificar que ativar resultado foca janela/tab corretas e fechar mantém foco nos resultados restantes.
- [ ] 5.4 Implementar região fixa compacta, rolagem da região comum, largura mínima e controle de overflow; verificar com dezenas de tabs e vários tamanhos de janela que nenhuma tab fica inalcançável.
- [ ] 5.5 Rolar automaticamente para a active tab acionada por busca/atalho e preservar ordem ao redimensionar; verificar com teste de UI de tab inicialmente fora da viewport.

## 6. Sessão, última tab e múltiplas janelas

- [ ] 6.1 Após `add-browser-history-session-recovery`, estender o schema proprietário com window/order/pinned/muted/groups/collapse e defaults retrocompatíveis; verificar restaurando fixtures de versão antiga e nova sem duplicar tabs.
- [ ] 6.2 Restaurar mute e organização, excluindo audible/loading transitórios; verificar com sessão que tocava áudio que a tab restaurada começa não audível até evento real.
- [ ] 6.3 Implementar preferência de fechar última tab para criar nova tab interna ou fechar somente a janela; verificar os dois modos com uma e múltiplas janelas.
- [ ] 6.4 Implementar transferência entre janelas com destino validado, ownership único e compensação/fallback documentado; verificar com testes de sucesso e falha que a tab nunca aparece em duas coleções nem desaparece.
- [ ] 6.5 Registrar tabs fechadas por operações em lote na recuperação de sessão conforme política existente; verificar que reopen restaura destinos fechados em ordem previsível.

## 7. Integração agêntica, migração e aceite

- [ ] 7.1 Aplicar o guard de controle agêntico a todas as novas operações main-process; verificar que chamadas diretas por IPC não contornam a UI bloqueada.
- [ ] 7.2 Garantir ressincronização agêntica após pin/group/reorder que preserva active e após close/move que muda active; verificar com testes do `BrowserManager` para cada classe de transação.
- [ ] 7.3 Remover os caminhos antigos de rebuild/ordenação somente após todo chamador usar transações; verificar com busca estática e suíte de regressão que não existe mutação paralela da ordem.
- [ ] 7.4 Executar `npm run typecheck`, `npm run lint`, `npm test`, suítes E2E de tabs/multiwindow/media-contract, `npm run build` e `openspec validate improve-tab-productivity --strict`; verificar exit code zero em cada comando.
- [ ] 7.5 Executar teste end-to-end com dezenas de tabs, fixadas, áudio, grupos, busca, batch close, restart e move entre janelas; verificar que estado restaurado, active tab e target CDP correspondem ao estado esperado.
