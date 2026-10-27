## Context

Ver `proposal.md` e deltas em `specs/`. `private-window-open` não possui handler; settings de perfil confirma troca sem hook; ao fechar qualquer janela o callback pode fechar todas as abas. `shutdown` tenta salvar após `mainWindow=null`; `webContents.close()` atual não espera `beforeunload`. Histórico usa uma linha JSON por perfil em SQLite, com limite de tamanho que pode ser excedido antes do limite nominal de retenção. A change de isolamento fornece contexto autoritativo.

## Goals / Non-Goals

**Goals:** fechar/trocar/restaurar janelas sem cruzar perfis nem perder dados confirmados; fluxos privados reais; recuperação legível após crash. **Non-Goals:** sync entre dispositivos, restauração do estado interno de páginas ou mudanças nos algoritmos de agentes.

## Decisions

1. **Lifecycle por janela com estados explícitos.** Registrar opening/active/closing/closed, mapear abas por owner e impedir mutação de outras janelas no callback `closed`. Troca de perfil cria/reusa janela vinculada a partição correta e só confirma settings/UI depois da nova janela e da sessão estarem prontas; em falha restaura anterior. Alternativa de alterar apenas activeProfile global produz UI falsa e tabs antigas.
2. **Privado usa partição não persistente e teardown por referência.** IPC `private-window-open` cria janela, preload/UI, sessão e primeira aba antes de confirmar; fechar a última janela resolve downloads pendentes conforme política existente e destrói somente dados temporários. Uma janela comum nunca compartilha permissões, histórico, lookup ou restore com privado.
3. **Fechar é uma transação cancelável.** Para cada aba da janela, aguardar resultado nativo de `beforeunload` com opções corretas da API Electron atual e confirmação do usuário; a UI não publica remoção antes do fechamento efetivo. No cancelamento abortar teardown e restaurar estado de closing. Para casos em que a API de BrowserView não garante evento, demonstrar o fluxo real e usar fechamento coordenado seguro, sem simular consentimento.
4. **Persistência antes da destruição.** Congelar revisão por janela/perfil, serializar só dados restauráveis, aguardar flush atômico antes de descartar a última fonte de estado; `before-quit`/`will-quit` e window-all-closed compartilham uma única coordenação idempotente. Distinguir shutdown limpo de crash somente após confirmar writes; timeouts mostram falha e mantêm snapshot válido anterior.
5. **Recuperação escolhe versão confirmada mais recente.** Store primário e fallback contêm revisão/checksum; leituras comparam versões, validam perfil e migrações e reconciliam primário após fallback. Histórico deixa de depender de um JSON monolítico por perfil: migrar para visitas indexadas com transação e paginação, ou shard versionado se uma avaliação com volumes reais provar necessidade; índices cobrem perfil, timestamp e busca. Migração é idempotente, mantém backup até verificação, aceita dados legados e tem rollback legível.
6. **Crash de renderer é local.** Eventos `render-process-gone` e `unresponsive` criam estado de erro/recarga só na tab correta, descartam views destruídas e impedem comandos atrasados de usar nova aba por fallback.

## Risks / Trade-offs

- [Prompt `beforeunload` difere entre plataformas] → testes instalados com formulário dirty e cancelamento/confirmação, adaptar coordenador ao runtime atualizado.
- [Shutdown bloqueado por disco] → escrita atômica com prazo e erro visível, sem declarar snapshot limpo antes de commit.
- [Migração de histórico legado é volumosa] → backup, transações em lotes e marcação de progresso retomável; validar dados antigos e novos por perfil.
- [Downloads privados sobrevivem à última janela] → aplicar política existente de manter host temporário ou cancelar, sem persistir sessão privada.

## Migration Plan

Introduzir novo store/leitor compatível em paralelo, migrar cópias e comparar contagem/checksum de perfis, ativar novo writer, manter backup do formato antigo até upgrade confirmado. Em caso de rollback, abrir formato antigo ou restaurar backup verificado. Implementar roteamento de janelas e fechamento antes de ligar mudança de comportamento na UI; E2E de restart normal/crash fecha a etapa.
