## Context

Ver `proposal.md` e os seis deltas em `specs/`. No startup, policies são anexadas a `session.defaultSession`, enquanto `tabs.ts` cria `session.fromPartition(persist:profile-...)`. `windowContextRegistry` e domínio de tabs já fornecem parte da associação confiável, mas IPCs legados e page tools usam `getActiveTab()` global; downloads aceitam `callerContext` opcional e sugestões listam tabs globalmente. Concessões, cookie policy e limpeza não convergem no contexto real.

## Goals / Non-Goals

**Goals:** usar um contexto confiável em cada operação e sessão, impedir acesso cruzado e garantir consentimento/teardown de capacidades sensíveis. **Non-Goals:** inventar uma nova UI completa de perfis (pertence a lifecycle), redefinir todas as decisões de produto sobre permitir/bloquear sites ou mudar a lógica do agente.

## Decisions

1. **Uma factory de sessões com instalação idempotente de policies.** Resolver perfil/partição no main, criar sessão, instalar permission request/check, display picker, cookies e download antes de criar `webContents`; manter registro por partição e remover callbacks/estado transitório no teardown. Incidente de instalação falha cancela criação. Alternativa de hooks globais na sessão default deixa partições reais desprotegidas.
2. **Contexto de requisição imutável.** `resolveRequestContext(event, optionalTarget)` valida `sender`, `senderFrame` principal, janela registrada, aba pertencente à janela, perfil e partição; o alvo de ações de aba nunca é `getActiveTab()` global. Canais com propósitos diferentes recebem schemas e guard explícitos. Renderer envia intenção/ID, não autoridade; callbacks assíncronos validam novamente quando consumidos. Alternativa de confiar em profileId/partition do payload abre bypass.
3. **Migrar por consumidores.** Navegação legada, comandos de janela, page tools, omnibox/sugestões, privacy, permissions e downloads recebem contexto obrigatório. Eventos de estado são roteados por owner, evitando `mainWindow.webContents.send` global. Compatibilidade do preload é mantida por wrappers que resolvem a janela no main, depois removida com busca por canais diretos restantes.
4. **Permissions coerentes.** Pedido composto câmera/microfone resulta em duas decisões; `check` consulta grant válido, origem, perfil e partição da mesma forma que `request`; display usa seleção da fonte + consentimento do SO. Revogar chama teardown de stream quando suportado e comunica recarga/erro quando o runtime não possibilita revogação imediata. Nenhuma ausência de handler cai no default de aprovação.
5. **Privacidade de cookies e dados.** Usar cálculo de registrable domain por Public Suffix List mantida; schemeful same-site onde aplicável. Preferência de cookies persiste por perfil e a operação de limpeza deriva sessão do contexto, com seleção de outros perfis apenas por fluxo privilegiado explícito. Redigir URLs de auth/popups antes do logger, nunca imprimir valores brutos por fallback.
6. **Teste de fronteira nativa.** Unit tests de resolver e schemas são complementados por Electron real com duas janelas/perfis, partição privada, página local pedindo permissões, download e consultas de suggestions. Verificar ausência de conteúdo nos eventos da outra janela, não só retorno `false` do mock.

## Risks / Trade-offs

- [Mudança de `check` pode quebrar mídia legítima] → fixture HTTPS local com grants/sistema e testes de câmera/microfone separados.
- [Session registries duplicam hooks] → instalar uma vez por sessão e liberar no encerramento; contar handlers em teste.
- [PSL/rules mudam] → dependência mantida e fixtures de eTLD+1, IP, localhost, IDN e domínios com sufixo composto.
- [IPCs legados escondidos] → inventariar todos os canais, falhar fechado para não migrados e testar old/new wrappers.

## Migration Plan

Introduzir context resolver/factory sem mudar UI, migrar consumidores em grupos com testes, ligar flag de bloqueio a operações legadas inseguras e removê-las após verificar referências. Conservar dados persistidos de perfil sem mover partições. Reverter código de roteamento é possível, mas nunca desativar policies em um build distribuído.
