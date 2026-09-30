# Matriz de cobertura dos requisitos

Auditoria de rastreabilidade dos 90 títulos de requisito/cenário das sete especificações desta change. “Evidência local” identifica testes, smoke tests ou relatórios existentes; “pendência” identifica validação que ainda não foi executada e permanece aberta em `tasks.md`. A presença de um teste local não é tratada como prova de instalador ou de outro sistema operacional. A validação estrita do OpenSpec passou em 2026-09-30.

## `agent-loop-runtime`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Agent orchestration runs in the Rust sidecar — Start an agent task; Execute an action; Reconcile after each mutation; Provider or sidecar failure | `crates/oyvyo-agent-sidecar/src/main.rs` (testes do serviço/tarefas); `src/tests/agent_loop_runtime.test.ts`; `src/tests/browser_task_runtime.test.ts`; `replay-report.md` | Coberto localmente; loop, mutations e falhas também exercitados pelo smoke browser. |
| Agent events are ordered and recoverable — Normal event stream; Event gap after process reconnect | `crates/oyvyo-agent-sidecar/src/main.rs` (testes de sequência/correlação); `src/tests/rust_sidecar_client.test.ts`; `src/tests/agent_loop_runtime.test.ts` | Coberto por testes de contrato e cliente; recuperação após reconexão real ainda requer validação de release. |

## `agent-permissions`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Classificação de comandos — Comando classificado; Adaptador preserva classificação; Palavra sensível não casa por substring | `src/tests/agent_permissions.test.ts`; `src/tests/browser_task_runtime.test.ts`; testes Rust de permissão em `crates/oyvyo-agent-sidecar/src/main.rs`; `replay-report.md` | Coberto; regressão “Passagens” e campos sensíveis aprovada. |
| Política de autorização — Comando negado; Consentimento encaminhado | `src/tests/agent_permissions.test.ts`; `src/tests/browser_task_runtime.test.ts`; `crates/oyvyo-agent-sidecar/src/main.rs` | Coberto; Rust bloqueia antes do dispatch e Electron encaminha a decisão correlacionada. |
| Decisão do usuário e expiração — Confirmação expirada; Página mudou durante o consentimento; Consentimento visível e falha observável | `src/tests/browser_task_runtime.test.ts`; `src/tests/chat_abort_and_ui_feedback.test.ts`; `src/tests/laya_ui_contract.test.ts`; testes de geração e permissão em `crates/oyvyo-agent-sidecar/src/main.rs`; `failure-matrix-report.md` | Expiração, invalidação, alerta acessível e feedback funcional cobertos; inspeção CUA confirmou estado de runtime indisponível no card de modelos sem alterar o layout aprovado. |

## `main-process`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Electron is the browser I/O adapter — Sidecar requests a page observation; Sidecar requests browser action; Electron UI re-render or delayed IPC; User denies required consent | `src/tests/browser_task_runtime.test.ts`; `src/tests/rust_sidecar_client.test.ts`; `src/tests/agent_permissions.test.ts`; `src/tests/internal_page_registry.test.ts`; `replay-report.md` | Fluxos de observação, execução, consentimento e páginas internas cobertos por contrato e smoke. |
| Migrate legacy app settings and clarify browser control — Legacy application data exists; Virtual input disabled; Existing Ollama selection loaded | `src/tests/user_data_migration.test.ts`; `src/tests/sidecar_startup_contract.test.ts`; `src/tests/ai_control.test.ts`; `src/tests/browser_profiles_settings_integration.test.ts` | Coberto em teste local; repetição em instaladores limpos dos três alvos permanece pendente em 8.3/9.6. |

## `model-backends`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Backend Embedded funcional ou removido — Reasoning local pelo sidecar; Fallback visual ShowUI; Embedded selecionado e funcional; Download e inicialização de modelo multimodal; Embedded removido da seleção; Painel do agente fechado; Artefato multimodal incompleto ou incompatível; Visão local não é usada para DOM rico; Visão necessária permanece local; Identidades dos modelos fixadas | `src/tests/embedded_models.test.ts`; `src/tests/local_models.test.ts`; `src/tests/visual_grounding_tool.test.ts`; `src/tests/vision_transport.test.ts`; Rust `model_download.rs`/`model_runtime.rs`; `implementation-inventory.md`; `replay-report.md`; `npm run smoke:browser` | Qwen e ShowUI/mmproj reais passaram em smoke no macOS arm64; empacotamento e inferência nos outros alvos permanecem pendentes em 2.6/6.6/8.1–8.3/9.6. |
| Backend Embedded funcional ou removido — Laya sempre ativo e não bloqueante; Usuário sem runtime instalado; Download iniciado no navegador; Artefato parcial e ação de reparar; Laya ativo independente de configuração legada | `src/tests/rust_laya_client.test.ts`; `src/tests/laya_ui_contract.test.ts`; `src/tests/sidecar_startup_contract.test.ts`; Rust `laya_runtime.rs`/`model_download.rs`; `failure-matrix-report.md`; smoke real do sidecar/browser | Warmup e uso sem bloquear a janela foram verificados localmente; instaladores sem runtimes externos e os alvos Windows/Linux seguem pendentes. |
| Backend Embedded funcional ou removido — Escalonamento Ollama ou cloud; Provider indisponível; Ollama e modelo escolhido pelo usuário; Modelos Ollama detectados | `src/tests/embedded_models.test.ts`; `src/tests/model_clients.test.ts`; `src/tests/llm_gateway.test.ts`; `crates/oyvyo-agent-sidecar/src/providers.rs`; `replay-report.md` | Coberto localmente, inclusive chamada ao modelo selecionado e falha/timeout do provider. |

## `page-understanding`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Entendimento visual como primeira evidência — Controle disponível no DOM/CDP; Alvo não representado no DOM; Controle visível com texto claro; Conteúdo visual diverge do DOM; Página sem modelo visual disponível; Página sem modelo de visão disponível | `src/tests/page_understanding_service.test.ts`; `src/tests/visual_perception_fixture.test.ts`; `src/tests/visual_grounding_tool.test.ts`; `src/tests/browser_task_runtime.test.ts`; `replay-report.md`; smoke de navegador | DOM-first, fallback ShowUI real e semântica de indisponibilidade cobertos; condições de pacote em cada SO permanecem ligadas a 6.6/8.1/9.6. |
| Fusão de evidências visuais e semânticas — Evidências concordantes; Evidências conflitantes; Controle semanticamente fraco | `src/tests/page_understanding_service.test.ts`; `src/tests/visual_perception.test.ts`; `src/tests/visual_critic.test.ts`; `src/tests/visual_perception_fixture.test.ts` | Coberto em fixtures de fusão, conflito, proveniência e freshness. |

## `action-execution`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Estratégia de clique única — Estratégia canônica definida; ID visual renovado; ID visual obsoleto; ID obsoleto; Alvo fora do DOM; Navegação de SPA executada uma única vez; Ação negada não entra em loop | `src/tests/browser_task_runtime.test.ts`; `src/tests/action_agent.test.ts`; `src/tests/cdp_input.test.ts`; testes Rust de ação/geração em `crates/oyvyo-agent-sidecar/src/main.rs`; `replay-report.md`; smoke browser | Coberto em contrato e ponta a ponta; clique SPA, grounding visual e falha/negação foram reproduzidos sem ação duplicada. |

## `rust-agent-sidecar-runtime`

| Requisito e cenários | Evidência rastreável | Estado |
| --- | --- | --- |
| Standalone sidecar with no user-installed toolchain — Start from a packaged browser; Unsupported or incomplete package | `src/tests/sidecar_startup_contract.test.ts`; `scripts/verify_packaged_resources.cjs`; `scripts/smoke_packaged_llama.cjs`; `implementation-inventory.md` | Recursos e workers do pacote macOS arm64 foram verificados localmente. Windows/Linux, instalador limpo e ausência de toolchain pré-instalada permanecem pendentes em 1.4/2.1/6.6/8.1/8.3/9.6. |
| Versioned private IPC protocol — Compatible handshake; Incompatible protocol; Invalid or oversized message | `src/tests/rust_sidecar_client.test.ts`; testes de protocolo em `crates/oyvyo-agent-sidecar/src/main.rs`; `npm run smoke:sidecar`; `failure-matrix-report.md` | Coberto em contrato e smoke local, incluindo frame inválido/oversized e handshake incompatível. |
| Browser startup is independent of sidecar readiness — Slow model initialization; Sidecar not ready for an agent task | `src/tests/sidecar_startup_contract.test.ts`; `src/tests/rust_laya_client.test.ts`; `src/tests/startup_coordinator.test.ts`; evidência de inicialização real em `implementation-inventory.md` | Janela e navegação mantidas durante startup/warmup; instalada nos três alvos ainda pendente. |
| Supervised sidecar lifecycle and safe recovery — Graceful browser shutdown; Sidecar crash during an action; Recoverable task after restart | `src/tests/rust_sidecar_client.test.ts`; `src/tests/browser_task_runtime.test.ts`; testes Rust de cancelamento/estado em `crates/oyvyo-agent-sidecar/src/main.rs`; `failure-matrix-report.md` | Shutdown, interrupção e ausência de replay automático cobertos; retomada durável em pacote e instalação limpa precisa de evidência de release. |
| Resource ownership and model lifecycle — Laya background warmup; Laya permanent core service; Visual panel closed; Model download progress; Resource pressure | `src/tests/rust_laya_client.test.ts`; `src/tests/laya_ui_contract.test.ts`; `src/tests/embedded_models.test.ts`; Rust `laya_runtime.rs`/`model_download.rs`; `implementation-inventory.md` | Warmup, residência, progresso e limites cobertos localmente; estados visuais aprovados em 4.5 e recursos de cada pacote em 6.6/8.1/9.6 ainda abertos. |
| Model and browser-data privacy boundary — Page observation request; Untrusted path in protocol | `src/tests/rust_sidecar_client.test.ts`; `src/tests/privacy_and_permission_regression_gate.test.ts`; Rust `session_storage.rs`/`main.rs`; `failure-matrix-report.md` | Snapshot limitado, privacidade e rejeição de path traversal cobertos por testes; auditoria final de release ainda pendente. |

## Lacunas de evidência de release

Esta matriz não fecha a validação multiplataforma por inferência. Os cenários de distribuição e uso sem runtime de terceiros ainda precisam de evidência nativa em macOS arm64, Windows x64 e Linux x64, conforme tarefas 1.4, 2.1, 2.6, 6.6 e 8.1–8.3. Baseline/medição comparativa continua pendente em 2.7/9.5. Os smoke tests locais comprovam execução no host macOS arm64 apenas. A revisão de cobertura 9.7 e a matriz de falhas no host 9.4 estão concluídas; tarefas 9.1 e 9.6 permanecem abertas até anexar os resultados dos runners nativos e dos ambientes limpos.
