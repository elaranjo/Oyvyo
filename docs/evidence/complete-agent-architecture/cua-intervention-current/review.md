# Fechamento da tarefa 7.1 — intervenção e tarefa em segundo plano

Data: 2026-11-09  
Resultado da rodada CUA: `passed: true`; aceitação ampla: `not-attested`.

## Critérios verificados

| Critério de 7.1 | Evidência atual |
| --- | --- |
| Intervenção durante planejamento, despacho e avaliações de efeito/conclusão cancela decisões obsoletas, atualiza a observação e retoma a mesma tarefa | Matriz de quatro fases em `intervention-resume-current/review.md`; mesmo `task_id`, geração nova, origem humana registrada e respostas/ações antigas descartadas. |
| Intervenção real na página vinculada é identificada e reconciliada automaticamente durante a sessão | Esta rodada usou clique CUA nativo no botão da página sintética enquanto o planejador aguardava. O recibo `PUBLIC_ACTIVITY_RECEIPT` apareceu, o planejamento antigo foi encerrado e o mesmo `task_id` foi reavaliado. |
| Histórico e orçamento não são reiniciados | Checkpoint antes/depois preserva identidade e limites; `action_used` permaneceu 0 e `planning_used` avançou de 1 para 2 pela reavaliação. `user_assisted` e `human_intervention/changed` foram registrados. |
| Outra aba/janela pode ficar em primeiro plano sem retarget ou roubo de foco | `background-tab-task` e `background-window-task` exercitam a página vinculada em segundo plano. A ação continua no alvo original, a janela/aba alheia permanece selecionada e não ocorre espera `task_tab_inactive`. |
| Interação no chrome/outra aba não vira mutação da página da tarefa | As provas de origem da matriz e os ensaios de outra aba/janela mantêm separadas as sequências de atividade e não atribuem a interação alheia como assistência à tarefa. |

## Interpretação do resultado e limites

A tarefa desta rodada terminou `suspended` com `last_delivery: pending`. Isso é deliberado: 7.1 verifica intervenção, invalidação e retomada; não autoriza afirmar que o objetivo do usuário foi entregue. O resultado visual e o checkpoint não são promovidos a aceite da entrega. A aceitação real do cenário Google em 0.7 permanece aberta.

A tentativa anterior `cua-intervention-20261109-unlocked` saiu com código 1 porque o harness aguardava apenas disposição `completed`. Seu checkpoint final já registrava o mesmo `task_id`, `user_assisted: true`, geração 3, limites preservados e disposição `suspended/pending`; a asserção misturava retomada da tarefa com confirmação de entrega. O modo foi corrigido para aceitar suspensão somente depois de confirmar identidade, reobservação, incremento de planejamento, limites, efeito e recibo. A rodada atual passou com essa condição e preserva `deliveryNotAttested: true`.

A tentativa feita com o Mac bloqueado continua preservada como evidência de que CUA não conseguiu enviar input enquanto o SO estava bloqueado. Não se afirma suporte a intervenção em tela bloqueada nem se atribui causa de produto aos timeouts concorrentes daquele ambiente. O teste atual ocorreu com o Mac disponível.

Provider, planejamento e avaliadores foram fixtures locais; a intervenção na página foi input CUA nativo automatizado, não operação manual nem inferência de modelo real. A prova não cobre entrega final, qualidade de modelo, pacote instalado, todas as plataformas ou aceite amplo do produto. Os estados `not-attested` e as demais tarefas abertas permanecem.

## Verificações desta rodada

- `npm run build` passou (sidecar Rust de release, UI, TypeScript, preload e ícones).
- Vitest focado: 4 arquivos, 533 testes passaram (`window_input_activity`, `tab_cdp_coordinator`, `chat_abort_and_ui_feedback`, `browser_task_runtime`).
- Harness Electron/CUA: exit 0, `passed: true`, encerramento limpo, hashes congelados inalterados.
- Evidência bruta desta rodada: `results.json`, `app-diagnostics.json`, `app.log`, `fixture-prompts.json`, `frozen-before-run.json` e `result.png`.
- A rodada registra `physicalEffects: 1`, `plannerRequests: 2`, `sameTaskAutomaticResume: true`, `plannerResponseInvalidated: true`, `budgetNeverReset: true`, `deliveryCompleted: false` e `safelySuspendedAfterResume: true`.
