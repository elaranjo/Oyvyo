# Recibo final de arquitetura

## Revisão executada

- Checkout: clone local limpo em /tmp/aether-browser-task-1-7-4f3c6e41, detached no commit b9ae912967315ffa59fb5ed5f61be91827d938ee (development). O checkout mantido continua em development, sem alterações de build; nenhum push ou publicação foi feito.
- Ambiente: macOS arm64, Node v24.22.1, npm 11.19.1, Rust 1.99.1.
- Base de evidência do porte: [destination-integration-receipt.md](destination-integration-receipt.md). Complementa este recibo com a origem/destino da integração e seus checks; este recibo repete os checks no SHA final.

## Cinco pontos de arquitetura

| Ponto | Caminho de produção | Caso permitido observado | Caso proibido/rejeitado observado | Comando no SHA final | Limitação |
|---|---|---|---|---|---|
| 1. Responsabilidades e regras explícitas | src/core/typed_effect_expectation.ts, src/core/effect_assessment.ts, src/core/completion_delivery_projection.ts; crates/oyvyo-agent-sidecar/src/jsonl_framing.rs | Projeções tipadas aceitam dados válidos e framing preserva mensagens fragmentadas e frame final sem newline (src/tests/typed_effect_expectation.test.ts, effect_assessment.test.ts, completion_delivery_projection.test.ts; testes Rust jsonl_framing). | Entrada ausente/inválida, escopo ou geração divergente são rejeitados; framing acima do limite é rejeitado e recupera o frame seguinte. | npm test -- --testTimeout=15000; cargo test --workspace --locked -- --test-threads=1 | 6.028 testes TS e 806 testes Rust passaram; 14 testes Rust ignorados por dependências externas documentadas. |
| 2. Orquestradores sem ciclo de dependência | src/main/tabs.ts, src/main/page_tools_dispatcher.ts, composição em src/main.ts; src/core/browser_task_runtime.ts; crates/oyvyo-agent-sidecar/src/main.rs e jsonl_framing.rs | Registro de abas recebe as operações do dispatcher pela composição; caminhos runtime permitidos chegam ao dispatcher sem ciclo de valores; framing serializa uma mensagem JSONL completa. | Fixture de ciclo tabs/dispatcher e dependência Electron direta/indireta falham com caminho de import; casos estão em src/scripts/check_architecture.test.cjs. | npm run check:architecture:test; cargo test --workspace --locked -- --test-threads=1 | O checker protege os módulos e regras listados em src/scripts/architecture-boundaries.json; não declara proteção universal para todo módulo do projeto. |
| 3. Autoridade por janela, perfil, partição e IPC | src/main/ipc.ts, src/security/trusted_browser_caller.ts, src/navigation/navigation_ipc.ts, src/main/tabs.ts, src/main/page_tools_dispatcher.ts, handlers de downloads/permissões/privacidade | Caller principal autorizado opera no próprio contexto; handlers autorizados mantêm owner/partição e enviam eventos somente às janelas correspondentes (src/tests/main_ipc_authorization.test.ts, navigation_ipc_race.test.ts, trusted_browser_caller.test.ts, suites por família). | Subframe, sender destruído, ID inválido, payload inválido e partição cruzada são recusados; testes com promise controlada confirmam zero efeito quando o sender/owner se invalida durante await. | npm test -- --testTimeout=15000; npm run typecheck; npm run lint | Prova atual em Vitest no macOS. A tarefa 3.5 permanece aberta: falta smoke empacotado derivado deste SHA para os cenários aplicáveis, além de consentimento/indicador real e targets Windows/Linux. Consultar [isolation-acceptance-crosswalk.md](isolation-acceptance-crosswalk.md). |
| 4. Decisão, efeito e conclusão do agente separados | src/main/chat.ts, src/core/browser_task_runtime.ts, src/core/effect_assessment.ts, src/core/completion_delivery_projection.ts, src/core/rust_sidecar_client.ts, crates/oyvyo-agent-sidecar/src/protocol.rs | Pelo chat, confirmação correlacionada com a aba/janela de origem produz resultado concluído; progresso só ocorre após avaliação de efeito e observação atual (src/tests/chat_task_architecture_integration.test.ts, browser_task_runtime.test.ts). | Sem confirmação, fluxo recupera e suspende sem sucesso falso; cancelamento enquanto provider está pendente descarta resposta tardia (chat_task_architecture_integration.test.ts). | npm test -- --testTimeout=15000; node src/scripts/verify_agent_baseline_audit.cjs | Os três cenários integrados são sintéticos e locais. Não alegam provider real, holdout, qualidade de modelo ou aceite global; mudanças das changes de origem continuam com seus próprios status. |
| 5. Regressão arquitetural no CI | src/scripts/architecture-boundaries.json, src/scripts/check_architecture.cjs, src/scripts/check_architecture.test.cjs, .github/workflows/ci.yml, CONTRIBUTING.md | As seis fixtures incluem type-only permitido e composição sem ciclo; checker real aprova os três módulos protegidos. CI roda verificador e fixtures após npm ci; guia explica o diagnóstico. | Fixtures rejeitam Electron direto/por reexport, ciclo de valores e exceção type-only aplicada fora da lista permitida. | npm run check:architecture:test; openspec validate consolidate-browser-architecture-boundaries --type change --strict --no-interactive | Verificado localmente e no YAML versionado; não foi iniciada execução remota, portanto o resultado do GitHub Actions não foi atestado. |

## Verificações no SHA final

| Verificação | Resultado |
|---|---|
| npm ci e npm run install:electron | Passaram; npm reportou 21 vulnerabilidades no conjunto instalado, não tratadas por este recibo. |
| npm run typecheck | Passou. |
| npm run lint | Passou com 0 erros e 15 avisos existentes de diretivas ESLint sem uso. |
| npm run check:architecture:test | Passou: 6/6 fixtures; checker real aprovou 3 módulos protegidos, sem caminho runtime proibido nem ciclo tabs/dispatcher. |
| npm run verify:evidence-tree | Passou: 3/3 testes de política e verificação da árvore. |
| node src/scripts/verify_agent_baseline_audit.cjs | Passou: 63 critérios, 1 implemented, 49 partial, 13 unproved, 379 etapas ativas, 1.024 arquivos fonte e 221 caminhos de evidência local indisponíveis; acceptance: not-attested. |
| npm test -- --testTimeout=15000 | Passou: 274 arquivos, 6.028 testes. O timeout aumentado só acomoda o teste de proveniência que varre evidências e excedeu o timeout padrão de 5s sob a suíte completa; o teste isolado passou 10/10. |
| cargo test --workspace --locked -- --test-threads=1 | Passou: sidecar 650 aprovados e 14 ignorados; core 156 aprovados. Avisos Rust existentes foram reportados. |
| npm run build | Passou no clone temporário. rust-objcopy não conseguiu carregar libLLVM.dylib para strip; o build release terminou mesmo assim. |
| git diff --check e validação OpenSpec estrita | Passaram. Clone final ficou limpo no SHA registrado. |

## Estado de aceite

Tarefa 5.6 concluída com recibo reproduzível no SHA b9ae912967315ffa59fb5ed5f61be91827d938ee. A tarefa 3.5 continua explicitamente aberta; este recibo não a promove nem altera status das changes de origem. O change não foi arquivado. Nenhuma alteração foi enviada a main, publicada ou enviada ao remoto.
