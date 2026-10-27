## 1. Owner de janela e troca de perfil

- [ ] 1.1 Mapear caminhos de criação/close de janelas e abas, hooks de profile switch, IPC privado, shutdown e stores; verificar diagrama de estados e identificação de cada fallback global.
- [ ] 1.2 Construir coordenador de ciclo de vida por janela com owner/revisão e transições opening/active/closing/closed; verificar dois perfis simultâneos sem mutação cruzada em teste de domínio.
- [ ] 1.3 Conectar `registerSwitchHook` a criação/seleção real de janela/sessão/abas do perfil escolhido; verificar que UI e dados B aparecem só após contexto B pronto.
- [ ] 1.4 Tratar falha e corrida de troca de perfil com rollback do foco/settings e erro ao usuário; verificar simulação de falha na criação sem `activeProfile` mentiroso.
- [ ] 1.5 Remover cleanup global de tabs/mainWindow no callback de uma janela, mantendo shutdown somente após último owner elegível; verificar fechar B enquanto A continua navegável.

## 2. Janela privada funcional

- [ ] 2.1 Registrar `private-window-open` com validação do sender e conectar ação de UI/atalho a janela privada real; verificar abertura e primeira navegação sem IPC órfão.
- [ ] 2.2 Associar partição não persistente, contexto de abas, políticas da change de isolamento e indicador privado antes de mostrar sucesso; verificar cookie/permission/download separados da janela comum.
- [ ] 2.3 Implementar fechamento da última janela privada respeitando política de downloads ativos, cleanup de sessão, grants/sugestões e handles; verificar ausência de dados privados após restart e continuidade de downloads conforme escolha.

## 3. Fechamento e recuperação do renderer

- [ ] 3.1 Adaptar close de aba e janela para esperar o resultado nativo de `beforeunload` na API Electron atual, sem usar `preventDefault` invertido; verificar fixture com formulário dirty cancelando e confirmando.
- [ ] 3.2 Adiar remoção da tab da coleção, lista de fechadas e evento de sucesso até confirmação da destruição; verificar que cancelamento não altera seleção nem snapshot.
- [ ] 3.3 Coordenar fechamento de múltiplas abas quando uma cancela e preservar as sobreviventes com owner/revisão consistentes; verificar janela com duas páginas dirty sem perda.
- [ ] 3.4 Tratar `render-process-gone` e `unresponsive` por aba com estado de erro, recarga e encerramento, sem cair em outra aba ativa; verificar destruição forçada e recuperação da aba B.

## 4. Snapshot e shutdown

- [ ] 4.1 Capturar snapshot de todas as janelas/perfis por revisão antes de destruir views, descartando dados privados e transitórios; verificar URLs, seleção, ordem e perfil num teste de duas janelas.
- [ ] 4.2 Tornar shutdown idempotente para `before-quit`, `window-all-closed` e fechamento individual e aguardar flush confirmado; verificar restart após fechar última janela e ausência de callback duplo.
- [ ] 4.3 Gravar snapshots atomicamente com revisão/checksum e backup válido, marcando shutdown limpo somente após commit; verificar falha e crash injetados durante write.
- [ ] 4.4 Comparar fonte principal e fallback na leitura, escolher versão íntegra mais recente e reconciliar a outra, sinalizando conflito irrecuperável; verificar primário N-1, fallback N e restart N.
- [ ] 4.5 Migrar/validar formatos antigos de sessão com cópias reais e entradas corruptas, preservando backup para rollback; verificar número de abas/janelas após dois restarts.

## 5. Histórico durável

- [ ] 5.1 Reproduzir limite de armazenamento no retention default com URLs/títulos representativos e registrar ponto de falha; verificar fixture de volume e número de visitas restauradas.
- [ ] 5.2 Implementar armazenamento de visitas indexadas por perfil/tempo e migração transacional retomável do JSON legado, ou shard versionado se benchmark justificar; verificar contagem, ordem, busca e delete por perfil após restart.
- [ ] 5.3 Confirmar write antes de limpar `dirty` e resolver flush pendente em close, sem fallback silencioso stale; verificar erro de primário, fallback mais recente e retomada no próximo startup.
- [ ] 5.4 Aplicar retenção/limpeza e importação idempotente sobre novo store, mantendo histórico privado fora de disco; verificar cutoff, deduplicação e limpeza por intervalo/perfil.
- [ ] 5.5 Testar histórico legado maior que o limite anterior e rollback por backup, sem descartar visitas novas confirmadas; verificar reconciliação por contagem/checksum.

## 6. Aceitação

- [ ] 6.1 Rodar E2E Electron instalado com dois perfis/duas janelas, privado, fechamento cancelado, restart limpo e crash, comparando UI e dados em disco; verificar cada cenário dos deltas.
- [ ] 6.2 Rodar typecheck/lint/suíte, Rust persistence tests, build por host e `openspec validate complete-browser-lifecycle-and-recovery --strict`; verificar exit zero ou registrar infraestrutura inconclusiva sem aprovar release.
- [ ] 6.3 Documentar formato/migração de dados, decisões de recuperação, backup e rollback para suporte; verificar runbook com passos testados numa cópia de perfil.
