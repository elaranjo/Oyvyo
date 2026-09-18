## 1. Modelo e store versionado de favoritos

- [ ] 1.1 Confirmar como pré-requisitos `ProfileContext`/store factory, o contrato confirmado da omnibox e `internal-page-registry`; verificar com testes de contrato que sender/tab resolve exatamente um perfil, a omnibox fornece URL confirmada e a route de nova aba pode ser registrada sem criar novo router.
- [ ] 1.2 Definir schema versionado para nós de pasta/favorito, raízes ordenadas, metadados e preferências da barra; verificar com testes de schema que árvores válidas serializam e ciclos, IDs duplicados e filhos ausentes são rejeitados.
- [ ] 1.3 Implementar store main-process criado exclusivamente pela factory do `ProfileContext`, com defaults, escrita atômica e recuperação de arquivo inválido; verificar em dois diretórios temporários que primeira inicialização, reinício, falha de replace e corrupção nunca cruzam dados.
- [ ] 1.4 Implementar comandos puros de create/update/remove/move/reorder com validação de revisão base; verificar com testes unitários que invariantes, ordem e conflitos de revisão são preservados.
- [ ] 1.5 Implementar a política única de canonicalização/equivalência de URLs; verificar com testes tabelados para casing, portas padrão, fragmentos, queries e páginas distintas na mesma origem.
- [ ] 1.6 Expor snapshot, lookup e mutações por preload/IPC estreito, derivando `ProfileContext` do sender e filtrando eventos por perfil; verificar com integração de dois renderers que conflitos são recuperados e queries/eventos/mutações permanecem isolados.

## 2. Migração legada e importação/exportação

- [ ] 2.1 Após 1.3 e 1.5, implementar o handshake que lê as chaves legadas somente na janela do perfil inicial quando seu store reporta migração pendente; verificar com fixture de dois perfis que o payload chega uma vez ao `Default` e nunca ao segundo perfil.
- [ ] 2.2 Persistir importação legada e marcador de conclusão na mesma transação, removendo as chaves somente após confirmação; verificar com teste de crash/retry que nenhuma entrada é perdida ou duplicada.
- [ ] 2.3 Produzir relatório de migração com adicionados, duplicados e inválidos; verificar com fixture mista que contagens e itens persistidos correspondem exatamente.
- [ ] 2.4 Adaptar importadores de browsers e arquivos para uma árvore intermediária e merge transacional compartilhado; verificar com testes Firefox, Safari e Chromium que hierarquia, ordem e deduplicação são preservadas.
- [ ] 2.5 Implementar exportação HTML interoperável sobre snapshot consistente e picker nativo; verificar importando o arquivo gerado em um parser/browser de teste e comparando títulos, URLs, pastas e ordem.
- [ ] 2.6 Integrar resultados neutros de cancelamento e erros de leitura/gravação; verificar com testes que cancelamento não altera o store e falha pré-confirmação não produz importação parcial.

## 3. Superfícies compartilhadas de favoritos

- [ ] 3.1 Após 1.6, substituir o acesso gravável do `BookmarkManager` por cliente profile-scoped do store revisionado; verificar com busca estática automatizada que nenhuma mutação de produção permanece em `localStorage` e com teste de compatibilidade que a projeção legada ainda lê durante o cutover.
- [ ] 3.2 Implementar o editor da estrela integrado à URL confirmada da tab ativa, incluindo criar, atualizar, mover e remover; verificar com testes de UI que a mesma URL nunca gera duplicata e páginas não persistíveis desabilitam a ação.
- [ ] 3.3 Construir o gerenciador com árvore hierárquica, pesquisa, edição, exclusão confirmada e drag-and-drop; verificar com testes de componente e integração que todas as mutações reaparecem após reiniciar o store.
- [ ] 3.4 Atualizar a barra para projeção eventada, overflow, pastas, menu contextual e reordenação confirmada; verificar com teste E2E em viewports fixas de 1280 e 640 px que mutações do gerenciador atualizam ordem/conteúdo sem reload.
- [ ] 3.5 Implementar navegação por teclado, foco visível, nomes acessíveis e anúncios de reorder nas superfícies; verificar com testes Playwright de sequência de teclas e auditoria automatizada sem violações críticas.
- [ ] 3.6 Remover favoritos artificiais de teste do fluxo de produção; verificar com perfil limpo que a barra/manager inicia vazio sem entradas sintéticas.

## 4. Fundação segura da nova aba

- [ ] 4.1 Registrar o descriptor fixo da nova aba no `internal-page-registry` existente, sem registrar outro scheme/router; verificar com teste de registry que rota duplicada/desconhecida falha e o descriptor válido abre offline na partição do `ProfileContext` correto.
- [ ] 4.2 Criar documento empacotado com CSP estrita, sem Node integration, e preload exclusivo para pesquisa, shortcuts, preferências e navegação; verificar com teste de segurança que APIs genéricas e filesystem não estão expostos.
- [ ] 4.3 Adicionar store versionado profile-scoped para atalhos fixados e visibilidade de seções; verificar em fixture de dois `ProfileContext`s persistência, reorder, remoção, fallback corrompido e ausência de leitura cruzada.
- [ ] 4.4 Implementar projeção opcional de recentes a partir de `add-browser-history-session-recovery`, sem fetch remoto; verificar com história ausente/desativada que a seção some e pesquisa/atalhos continuam funcionais.

## 5. Experiência da nova aba

- [ ] 5.1 Após 4.1–4.3 e o contrato de pesquisa da omnibox, construir a página responsiva com pesquisa, atalhos e personalização; verificar com testes E2E em viewports fixas que ações essenciais permanecem acessíveis.
- [ ] 5.2 Encaminhar pesquisa ao motor configurado e transferir `Ctrl/Cmd+L` para a omnibox; verificar com teste end-to-end que só uma edição fica ativa e a pesquisa navega na tab atual.
- [ ] 5.3 Implementar CRUD e reorder de atalhos fixados, incluindo referências opcionais a favoritos sem acoplamento destrutivo; verificar que excluir um favorito não remove silenciosamente o shortcut correspondente.
- [ ] 5.4 Implementar seções opcionais e recentes locais; verificar com testes que desabilitar recentes persiste e nenhum conteúdo de histórico é enviado por rede.
- [ ] 5.5 Completar semântica de teclado e acessibilidade da página; verificar com sequência automatizada Tab/Shift+Tab/Enter/Escape e auditoria sem violações críticas.

## 6. Integração com tabs, importação e omnibox

- [ ] 6.1 Após 4.1, alterar criação sem URL para o endereço interno, preservando links, reopen e restauração explícita; verificar com testes de tab-management para cada origem de criação.
- [ ] 6.2 Publicar título, URL apresentada e origem interna corretos no snapshot de tab; verificar que omnibox e barra de tabs nunca representam a nova aba como site web externo.
- [ ] 6.3 Integrar o relatório do browser-import e atualizar barra, manager e estrela após commit; verificar importando fixture mista que todas as superfícies refletem a mesma revisão sem reinício.
- [ ] 6.4 Integrar a estrela ao estado de edição da omnibox sem sobrescrever texto não confirmado; verificar com teste de componente que mudanças de favoritos durante edição preservam o draft.

## 7. Aceite e migração

- [ ] 7.1 Executar migração sobre cópias de perfis vazio, válido, duplicado e corrompido; verificar contagens, idempotência e ausência de perda em duas inicializações consecutivas.
- [ ] 7.2 Executar `npm run typecheck`, `npm run lint`, `npm test`, suítes E2E de bookmarks/new-tab, `npm run build` e `openspec validate complete-bookmarks-new-tab-experience --strict`; verificar exit code zero em cada comando.
- [ ] 7.3 Executar um fluxo end-to-end de salvar pela estrela, mover em pasta, reordenar na barra, exportar, remover e reimportar; verificar que o estado final corresponde à coleção exportada.
- [ ] 7.4 Executar teste automatizado da nova aba com rede bloqueada e spies para Node/IPC/request; verificar carregamento completo, zero requests externos e rejeição de canais não declarados.
