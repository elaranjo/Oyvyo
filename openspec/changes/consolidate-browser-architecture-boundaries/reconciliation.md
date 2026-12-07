# Reconciliação Marco B × checkout atual

## Fonte de trabalho e limites da evidência

- A matriz inicial abaixo registra o estado observado ao iniciar 1.2, antes das implementações das tarefas 1.3–1.6: `/Users/ernanelaranjo/Projects/Aether-Browser`, branch `development`, HEAD `3851ed2c8f8fc299c34f863f47be3c67d4a53444`, primeiro pai `8df6fee3990c0989237975b86594f2cf04b553c5`.
- Conforme a orientação do mantenedor, a árvore atual é a fonte do código. O SHA histórico `e83bbdc7c4d3f244bb99425ac18bc9bfd82c7448` e os SHAs das seções 6–9 são proveniência do recibo; os objetos não estão nesta cópia, portanto não se afirma integração do histórico.
- Estado inicial de 1.2: 65 arquivos versionados modificados, 502 removidos e 19 não rastreados. As sobreposições paralelas já existentes com o grupo 1 eram `src/core/browser_task_runtime.ts` e `crates/oyvyo-agent-sidecar/src/main.rs`; ambas foram preservadas. O estado atual do worktree é recontado na tarefa 1.1; as alterações produzidas por 1.3–1.6 são documentadas separadamente e não são atribuídas ao objeto do candidato.

## Matriz-base dos subitens arquivados em 1.2

“Presente” confirma que o caminho/caso estava no checkout no início de 1.2; não significa que o teste foi executado ou que o aceite funcional foi atendido. Esta fotografia é mantida como proveniência da decisão de trabalho.

| Subitem | Estado | Evidência no checkout | Próxima ação |
|---|---|---|---|
| 6.1 | Presente | `src/tests/browser_task_runtime.test.ts` contém os casos nomeados de efeito não confirmado, avaliação indisponível e observação obsoleta. | Executar os três casos na 1.3. |
| 6.2 | Parcial | `parseEffectDecision` e `assessEffect` continuam em `src/core/browser_task_runtime.ts`; `src/core/typed_effect_expectation.ts` existe. `effect_assessment.ts`, `assessment_contract.ts` e o teste puro da extração não existem. | Extrair a transformação pura e preservar a chamada do runtime. |
| 6.3 | Presente | `src/core/visual_frame_lease.ts`, `src/tests/visual_frame_lease.test.ts` e cenários em `src/tests/browser_task_runtime.test.ts`. | Executar os testes focados na 1.3. |
| 6.4 | Parcial | `PendingEffectCheck` e `retirePendingBeforeImage` continuam em `browser_task_runtime.ts`; `OwnedVisualFrameReference` não aparece. | Concentrar bytes, fingerprint e liberação idempotente no dono; preservar o digest durante a recuperação. |
| 6.5 | Ausente | README não tem o mapa ação → observação → avaliação → próximo passo. | Adicionar links de código, spec e teste na 1.3. |
| 7.1 | Ausente | `src/main/tabs.ts:211`: `getBrowserManager?: () => any`. | Tipar o contrato de serviço na 1.4. |
| 7.2 | Ausente | `getHistoryService` e `getSessionCoordinator` também retornam `any` em `src/main/tabs.ts`. | Tipar os três getters e doubles de teste na 1.4. |
| 7.3 | Ausente | `getBrowserTabs()` aparece em 12 arquivos TS/TSX e 94 JS/CJS; inventário por arquivo está abaixo. | Migrar consumidores por ID, janela, iteração ou uso de teste/script na 1.4. |
| 7.4 | Ausente | `src/main/tabs.ts` exporta a `Map` mutável; testes e smokes chamam `clear()`. | Substituir por consultas/snapshot e setup/teardown explícitos na 1.4. |
| 8.1 | Parcial | `compact_action_fields` e `quoted_action_fields` e seus testes existem inline em `crates/oyvyo-agent-sidecar/src/main.rs`; os nomes atuais dos testes não incluem `action_fields_characterization`. | Na 1.5, rodar o filtro exato e garantir seleção > 0 antes de aceitar. |
| 8.2 | Ausente | `crates/oyvyo-agent-sidecar/src/action_field_projection.rs` não existe; o planejador chama funções inline em `main.rs`. | Extrair implementação e testes na 1.5. |
| 9.1 | Parcial | `src/main/agent_runtime_paths.ts` e `src/tests/agent_runtime_paths.test.ts` existem. | Validar comportamento de pacote/desenvolvimento na 1.6. |
| 9.2 | Parcial | `src/main.ts` chama `void rustSidecar.start()`; `src/tests/sidecar_startup_contract.test.ts` existe. `sidecar_startup.ts` e `startSidecarAndDeferCredentialSync` não existem. | Cobrir composição real com promises controladas e extrair helper na 1.6. |
| 9.3 | Parcial | Scripts e testes do gate/recibo existem; `npm run lint` cobre `src/**/*.{ts,tsx}`, não CJS. | Adicionar lint Node/CommonJS e validar scripts na 1.6. |
| 9.4 | Histórico | O recibo `marco-b-receipt.md` registra testes no SHA histórico e83bbdc7; não prova aceite no HEAD atual. | Emitir recibo do destino depois da integração, em 1.7. |

## Revalidação depois das tarefas 1.3–1.6

No mesmo worktree de `development`, após implementar 1.3–1.6, comparei os caminhos de produção e teste com a matriz-base. Os componentes seguem presentes no worktree; isso não os torna parte do SHA `3851ed2c` nem conclui o teste limpo de destino de 1.7.

| Subitem | Estado atual no worktree | Caminho de produção e prova associada | Ação que permanece |
|---|---|---|---|
| 6.1 | Coberto localmente | `runBrowserTask` em `src/core/browser_task_runtime.ts`; casos de efeito não confirmado, revisão inconclusiva e invalidação descritos em tasks 4.1–4.4. | Repetir a suíte integrada no SHA limpo em 1.7. |
| 6.2 | Implementado e coberto localmente | `projectEffectAssessment`/`parseEffectDecisionObject` em `src/core/effect_assessment.ts`, contrato em `assessment_contract.ts`, testes puros em `src/tests/effect_assessment.test.ts` e uso em `browser_task_runtime.ts`; ver tarefa 1.3. | Revalidar no destino limpo em 1.7. |
| 6.3 | Coberto localmente | `visual_frame_lease.ts`, `visual_frame_lease.test.ts` e cenários do runtime; ver tarefas 1.3 e 4.3. | Revalidar no destino limpo em 1.7. |
| 6.4 | Implementado e coberto localmente | `OwnedVisualFrameReference` em `visual_frame_lease.ts` guarda bytes/fingerprint e aposentadoria idempotente; `PendingEffectCheck` no runtime delega a posse e conserva a referência necessária à recuperação; ver tarefas 1.3 e 4.3. | Revalidar no destino limpo em 1.7. |
| 6.5 | Documentado | Seção de efeito no `README.md` liga runtime, projeção, spec e teste; ver tarefa 1.3. | Revalidar os links no destino limpo em 1.7. |
| 7.1 | Implementado e coberto localmente | `TabsBrowserManager` e getter tipado em `src/main/tabs.ts`; ver tarefa 1.4. | Revalidar typecheck no destino limpo em 1.7. |
| 7.2 | Implementado e coberto localmente | `TabsHistoryService` e `TabsSessionCoordinator` tipam os outros getters em `src/main/tabs.ts`; ver tarefa 1.4. | Revalidar typecheck e testes no destino limpo em 1.7. |
| 7.3 | Migrado no worktree | `getBrowserTab`, `getBrowserTabsForWindow`, `getBrowserTabsInOrder` e snapshots dão acesso por ID/janela/ordem; tarefa 1.4 registra a migração e os testes selecionados. | Revalidar busca, ordem e suites no destino limpo em 1.7. |
| 7.4 | Encapsulado no worktree | `getBrowserTabs()` devolve `ReadonlyMap` copiada; setup/teardown usa operações de teste explícitas. A busca atual abaixo não encontrou mutação por `getBrowserTabs()`. | Revalidar busca e suites de domínio/navegação no destino limpo em 1.7. |
| 8.1 | Caracterizado localmente | Três casos `action_fields_characterization` em `action_field_projection.rs` cobrem entrada vazia, multibyte e orçamento; ver tarefa 1.5. | Reexecutar filtro com seleção positiva no destino limpo em 1.7. |
| 8.2 | Extraído e coberto localmente | `action_field_projection.rs` é consumido por `crates/oyvyo-agent-sidecar/src/main.rs`; ver tarefa 1.5. | Revalidar suíte Rust e protocolo no destino limpo em 1.7. |
| 9.1 | Coberto localmente | `agent_runtime_paths.ts` e testes comportamentais descritos em 1.6. | Revalidar no destino limpo em 1.7. |
| 9.2 | Implementado e coberto localmente | `startSidecarAndDeferCredentialSync` em `src/main/sidecar_startup.ts`, consumido por `src/main.ts`, com promise controlada em `src/tests/sidecar_startup.test.ts`; ver tarefa 1.6. | Revalidar no destino limpo em 1.7. |
| 9.3 | Incluído no lint local | `package.json`/`eslint.config.mjs` incluem as três entradas CJS registradas em 1.6. | Reexecutar lint e gates no destino limpo em 1.7. |
| 9.4 | Parcial, ainda histórico | `marco-b-receipt.md` continua referindo o SHA candidato ausente; o código atual está no worktree e não em um SHA consolidado validado. | Criar recibo do destino somente após integrar e executar o clone limpo de 1.7. |

**Sobreposições e proveniência atuais:** o inventário original apontou duas alterações paralelas antes da implementação (`browser_task_runtime.ts` e `crates/oyvyo-agent-sidecar/src/main.rs`). As tarefas 1.3–1.6 agora também alteram esses arquivos no worktree e criam módulos novos descritos acima. Como o objeto do candidato está ausente e o worktree contém mudanças paralelas amplas, não atribuí esses hunks a SHAs do candidato nem tentei importar histórico.

## Inventário-base de consumidores de `getBrowserTabs()`

Busca reproduzível no início de 1.2: `rg -l 'getBrowserTabs\(' src --glob '*.ts' --glob '*.tsx' --glob '*.js' --glob '*.cjs'`. Encontrados 106 arquivos: 12 TS/TSX e 94 JS/CJS. A coluna “acesso” resume os padrões estáticos encontrados no arquivo; os números apontam linhas para revisão. Isso é inventário do checkout, não diff atribuído ao objeto e83bbdc7.

| Arquivo | Camada | Acesso detectado | Linhas |
|---|---|---|---|
| `src/main.ts` | produção | consulta por ID/presença, contagem, iteração/ordem | 167,186,465,488,… |
| `src/main/chat.ts` | produção | consulta por ID/presença | 240,247,283,305,… |
| `src/main/ipc.ts` | produção | consulta por ID/presença, contagem | 133,155,231,257,… |
| `src/main/tabs.ts` | produção | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho | 1196,3473,3488,3495 |
| `src/navigation/navigation_ipc.ts` | produção | consulta por ID/presença | 74,176,190 |
| `src/scripts/evaluate_after_action_failure_all_clicks.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 31,38,40 |
| `src/scripts/evaluate_archive_action_denial.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 32,39,41 |
| `src/scripts/evaluate_archive_permission_ui.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 32,39,41 |
| `src/scripts/evaluate_completion_after_action_failure.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 31,38,40 |
| `src/scripts/evaluate_completion_chat_all_clicks.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_autocomplete_authorized.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_autocomplete_holdout.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_autocomplete_replace_authorized.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_calendar_holdout.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_candidate.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 25,32,34 |
| `src/scripts/evaluate_completion_chat_failed_submission.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_failed_submission_authorized.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_fresh_cases.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_navigation_error.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_navigation_error_persistent.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_new_layout.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_no_guidance.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 25,32,34 |
| `src/scripts/evaluate_completion_chat_no_image.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_rendered.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_scroll.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_structural_holdout.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_chat_successful_submission.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,38,40 |
| `src/scripts/evaluate_completion_chat_visibility.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_dynamic_loading.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_completion_recovery_candidate.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 31,38,40 |
| `src/scripts/evaluate_completion_retry_positive.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 31,38,40 |
| `src/scripts/evaluate_external_restart_recovery.cjs` | script/smoke | consulta por ID/presença | 62 |
| `src/scripts/evaluate_loading_cua_intervention.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_loading_native_intervention.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_mutating_native_intervention.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 31,38,40 |
| `src/scripts/evaluate_retry_positive_all_clicks.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 31,38,40 |
| `src/scripts/evaluate_sensitive_relevance_integration.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 32,39,41 |
| `src/scripts/evaluate_visual_chat_color.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_delivery_diagnostic.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_implicit_temperature.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_natural.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_svg_independent.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_svg_meter.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_temperature_canvas.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_temperature_diagnostic.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_temperature_without_consent.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/evaluate_visual_chat_without_consent.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 30,37,39 |
| `src/scripts/smoke_chat_shared_readiness.cjs` | script/smoke | janela aparece no mesmo trecho, mutação da Map | 30 |
| `src/scripts/smoke_continued_recovery_delivery.cjs` | script/smoke | consulta por ID/presença | 60 |
| `src/scripts/smoke_credential_change_recovery.cjs` | script/smoke | iteração/ordem | 112 |
| `src/scripts/smoke_credential_effect_recovery.cjs` | script/smoke | iteração/ordem | 112 |
| `src/scripts/smoke_credential_retry_recovery.cjs` | script/smoke | iteração/ordem | 123 |
| `src/scripts/smoke_diagnostic_recovery_chain.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 56,104 |
| `src/scripts/smoke_external_native_tool_chat.cjs` | script/smoke | consulta por ID/presença, mutação da Map | 95,187,198,209,… |
| `src/scripts/smoke_human_activity_main.cjs` | script/smoke | consulta por ID/presença | 224,248 |
| `src/scripts/smoke_native_clipboard_task_chat.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 50,110,113,144 |
| `src/scripts/smoke_native_last_tab_replacement.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 72,88,104,114,… |
| `src/scripts/smoke_native_page_task_chat.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 50,112,115,150 |
| `src/scripts/smoke_native_pdf_task_chat.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 69,156,160,217 |
| `src/scripts/smoke_native_share_task_chat.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 25,47,55 |
| `src/scripts/smoke_native_tab_activation.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 39,41,51,129,… |
| `src/scripts/smoke_native_tab_activation_chat.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 86,107,121,135,… |
| `src/scripts/smoke_native_tab_close.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 59,112,121,127,… |
| `src/scripts/smoke_native_tab_creation_chat.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 38,72,88,104,… |
| `src/scripts/smoke_native_tab_self_close_chat.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 66,82,96,101,… |
| `src/scripts/smoke_native_tool_chat.cjs` | script/smoke | consulta por ID/presença, mutação da Map | 48,119,122,177 |
| `src/scripts/smoke_native_tool_contracts.cjs` | script/smoke | contagem, janela aparece no mesmo trecho, mutação da Map | 31,92,103 |
| `src/scripts/smoke_native_tool_execution.cjs` | script/smoke | contagem, janela aparece no mesmo trecho, mutação da Map | 35,120,129 |
| `src/scripts/smoke_native_tool_observation.cjs` | script/smoke | janela aparece no mesmo trecho, mutação da Map | 39,146 |
| `src/scripts/smoke_operational_recovery_chat.cjs` | script/smoke | consulta por ID/presença | 43 |
| `src/scripts/smoke_operational_recovery_ui.cjs` | script/smoke | consulta por ID/presença | 53 |
| `src/scripts/smoke_ordinary_completion_delivery.cjs` | script/smoke | consulta por ID/presença | 64 |
| `src/scripts/smoke_recovered_delivery_owner_release.cjs` | script/smoke | consulta por ID/presença | 60 |
| `src/scripts/smoke_recovered_task_delivery.cjs` | script/smoke | consulta por ID/presença | 55 |
| `src/scripts/smoke_recovery_admission_failure.cjs` | script/smoke | consulta por ID/presença | 61 |
| `src/scripts/smoke_recovery_attempt_cleanup.cjs` | script/smoke | consulta por ID/presença | 61 |
| `src/scripts/smoke_recovery_host_boundary.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 26,37,40 |
| `src/scripts/smoke_recovery_metadata_retry.cjs` | script/smoke | consulta por ID/presença | 60 |
| `src/scripts/smoke_recovery_write_failure.cjs` | script/smoke | consulta por ID/presença | 61 |
| `src/scripts/smoke_terminal_chat_seal.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 55,58,137,143 |
| `src/scripts/smoke_terminal_host_finalizer.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 94,113,165,188,… |
| `src/scripts/smoke_terminal_shutdown_protection.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, mutação da Map | 45,102 |
| `src/scripts/smoke_terminal_task_journal.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 66,76,122,127 |
| `src/scripts/smoke_terminal_window_authority.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, mutação da Map | 35,76 |
| `src/scripts/smoke_terminal_window_coordinators.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 48,51,89,99,… |
| `src/scripts/smoke_terminal_window_evidence.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, mutação da Map | 30,53,69 |
| `src/scripts/smoke_terminal_window_runtime.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho, mutação da Map | 59,64,92,97 |
| `src/scripts/smoke_whole_app_recovery.cjs` | script/smoke | iteração/ordem | 101 |
| `src/scripts/verify_encoded_export_dispatch.cjs` | script/smoke | consulta por ID/presença, mutação da Map | 51,89,95 |
| `src/scripts/verify_monotonic_human_quiet.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho | 26,42 |
| `src/scripts/verify_native_clipboard_dispatch_guard.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 26,47,52 |
| `src/scripts/verify_native_export_dispatch_guard.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho, mutação da Map | 17,26,32,33,… |
| `src/scripts/verify_native_page_delivery.cjs` | script/smoke | consulta por ID/presença, iteração/ordem | 25,76 |
| `src/scripts/verify_native_pdf_delivery.cjs` | script/smoke | consulta por ID/presença, iteração/ordem | 20,45 |
| `src/scripts/verify_native_pdf_dialog.cjs` | script/smoke | consulta por ID/presença | 19 |
| `src/scripts/verify_native_share_menu.cjs` | script/smoke | consulta por ID/presença, iteração/ordem | 20,34 |
| `src/scripts/verify_recovery_field_ui.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, mutação da Map | 30,34,83 |
| `src/scripts/verify_recovery_reentry_chat.cjs` | script/smoke | consulta por ID/presença, iteração/ordem, mutação da Map | 30,34,77 |
| `src/scripts/verify_window_chrome_intervention.cjs` | script/smoke | consulta por ID/presença, janela aparece no mesmo trecho | 31,33 |
| `src/tests/chat_abort_and_ui_feedback.test.ts` | teste | consulta por ID/presença, janela aparece no mesmo trecho | 158,203,250,252,… |
| `src/tests/main.test.ts` | teste | consulta por ID/presença, contagem, mutação da Map | 116,827,828,842,… |
| `src/tests/navigation_commands_and_shortcuts.test.ts` | teste | consulta por ID/presença, mutação da Map | 89,108,125 |
| `src/tests/navigation_snapshot_and_events.test.ts` | teste | consulta por ID/presença | 105,111 |
| `src/tests/tabs_navigation_history.test.ts` | teste | consulta por ID/presença | 181,196,246,274,… |
| `src/tests/tabs_shortcuts_and_reorder.test.ts` | teste | consulta por ID/presença, contagem, iteração/ordem, mutação da Map | 107,209,233,238,… |
| `src/tools/page_tools_dispatcher.ts` | produção | consulta por ID/presença, iteração/ordem, janela aparece no mesmo trecho | 81,88,100,114,… |

## Recontagem de consumidores após 1.4

Busca reproduzível no worktree revalidado: `rg -l 'getBrowserTabs\(' src --glob '*.ts' --glob '*.tsx' --glob '*.js' --glob '*.cjs'`. Encontrados 102 arquivos (4 em produção, 6 em testes e 92 em scripts). Todos os 102 caminhos aparecem no inventário-base; nenhum caminho novo foi encontrado. Quatro caminhos da lista inicial deixaram de referenciar `getBrowserTabs()` depois da migração: `src/main/chat.ts`, `src/main/ipc.ts`, `src/scripts/smoke_chat_shared_readiness.cjs` e `src/scripts/smoke_native_tool_observation.cjs`.

`src/main/tabs.ts::getBrowserTabs()` retorna `ReadonlyMap`; `getBrowserTabsSnapshot()` retorna array readonly, e existem acessores específicos por ID, janela e ordem. A busca `rg -n "getBrowserTabs\(\)\.(set|delete|clear)|getBrowserTabs\(\)\[[^]]+\]\s*=|getBrowserTabs\(\)\.(push|splice)" src --glob '*.{ts,tsx,js,cjs}'` não encontrou mutação do snapshot. O inventário-base continua disponível acima para conferir os consumidores originais; a mudança funcional e seus testes estão registrados em 1.4.
