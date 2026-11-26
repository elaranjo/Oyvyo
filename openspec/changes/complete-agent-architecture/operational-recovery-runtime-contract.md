# Recuperação operacional no chat/runtime existentes — 7.4 parcial

## Decisão e destino antes de admitir

agent-operational-recovery-resume é um endpoint separado da listagem, com seleção explícita fechada de taskId/revision/recordSha256. Não recebe perfil, partição, path, comando, aprovação ou orçamento do renderer. A fronteira ProfileIpcManager/TrustedBrowserCaller valida main-frame/shell/perfil/lifecycle e conexão antes/depois de recarregar o catálogo. Entrada obsoleta, dono ativo ou informação indispensável removida são recusados. Privado não consulta journal normal.

O main adquire uma lease física nova por claimRecoveryDestination e chama handleOperationalChatRecovery. O chat não passa pela classificação de intenção ou resumeTask comum: encaminha o registro e lease ao runBrowserTask já existente, com captura operacional explícita habilitada. Durante preparação, o callback exige o mesmo controlador de chat, nenhuma orientação pendente e lease corrente. O finally do host libera somente sua lease física; a reserva nativa tem recibo próprio. Este incremento expõe a função pelo preload/global.d.ts; ainda não acrescenta o componente de seleção na UI.

## Uma tarefa, um ciclo e orçamento original

recoverOperational é exclusivo com resumeTaskId/resumeTerminal e requer armazenamento normal explícito, captura durável e destino atual. O catálogo é validado de novo no runtime. admitOperationalRecovery preserva o task_id, revisão, piso de observação e orçamento original de ação/planejamento; globalActionBudget não é usado para estendê-lo. Nenhum startTask, resumeTask, macroplanejamento ou comando antigo é executado.

A captura automática comum fica inativa durante o gate. A aquisição DOM/AX/CDP/alvos atual do ciclo é reaproveitada, mas a submissão usa observeRecoveredTask. Consulta-se o contexto dedicado. Quando o efeito histórico está pendente, uma chamada independente de reasoning avalia o impacto atual; seu schema não admite confirmação causal. O runtime registra effect=uncertain e referências histórica/atual exatas, sem reconstruir conteúdo before ausente. A identidade do assessor é declarada; a prova deste incremento usa modelo de fixture, não atesta qualidade de inferência.

A avaliação existente de objetivo é reutilizada com contexto histórico explicitamente consultivo, expectativa minimizada e impacto atual. Exige evidência corrente, quote válido quando completo e requisito seguinte quando pendente/incerto. Página alterada invalida a avaliação e exige outra observação. Orientação/interação durante preparação invalida a recuperação, sem usar mutação normal no gate ou criar outra tarefa.

O registro dedicado atual só vincula evidência textual da página. Necessidade de visão mantém suspensão com limitação explícita; evidência visual/nativa não é retirada silenciosamente da avaliação para contornar a ausência de testemunho. Informação indispensável removida também mantém o gate. Completar essas capacidades e reentrada segura de informação permanece obrigatório.

## Finalização e handoff

Depois de registrar efeito quando exigido e objetivo, o runtime confere novamente a página e invoca finalizeOperationalRecovery com minimizador privado vinculado à tarefa e callback de destino atual. O commit nativo/CAS/readback já contratado precede o handoff. O guard de lease é retirado antes de onBound liberar a lease de preparação; a execução normal passa a usar as guardas de chat/captura existentes.

Pending/uncertain ativam a captura comum e continuam no mesmo ciclo, mantendo histórico incerto e orçamento. Completed devolve o resultado sustentado pela observação, sem gravar imediatamente terminalCompleted pela captura comum: o recibo Suspended durável permanece recuperável até confirmação da entrega no produto. A confirmação/aposentadoria durável desse resultado ainda precisa ser ligada ao protocolo/UI; não se fecha 7.4/8.3 por devolver sucesso ao chat.

Falha antes do handoff aborta o controlador de requests e tenta liberar somente o recibo original de admissão. Não chama cancelTask/pauseTask por ID antigo, não fabrica recibo quando falta ACK e não publica progresso suspended que criaria uma entrada de retomada comum sem tarefa nativa. Se um ModelClient local não abortável ainda estiver pendente após timeout, a liberação espera a liquidação dessa promessa. Promessa que nunca encerra pode manter a posse; cancelamento efetivo/recursos dos modelos locais e a matriz completa de shutdown continuam abertos.

Se o commit já foi instalado e seu ACK ou handoff falhar, a liberação administrativa pode recusar corretamente o dono finalizado. Conserva-se o checkpoint; não se afirma rollback, liberação bem-sucedida ou reconciliação automática de toda posse incerta. Completar reconciliação de admissão sem ACK, pós-commit/handoff e todas as corridas/teardown é trabalho restante.

## Provas e limites

Quinze testes adicionais de runtime cobrem caminho complete e continuidade pending, preservação de identidade/revisão/orçamento, efeito histórico incerto separado, falhas de dado/visão/orientação/avaliação/commit/handoff/destino/abort, ACK de admissão perdido, página alterada, promessa local em voo e schema causal inválido. São fixtures de protocolo/modelo/executor; não provam recepção ou raciocínio real de modelo.

Quatorze testes adicionais do IPC cobrem seleção atual, payload fechado, origem de escopo, stale/busy/missing/private/subframe/offline/lifecycle. O smoke smoke_operational_recovery_chat.cjs usa Electron/preload/IPC, registros/sessão/lease físicos, chat/runtime, BrowserManager/DOM/CDP e SDK/Rust/SQLite/restart reais. Fonte Authorized foi proposta/consentida no sidecar real com planner de fixture, sem despacho físico. Confere orçamento de planejamento não zero preservado, ausência de start/resume/next_action na recuperação completa, avaliação incerta anterior à de objetivo, commit minimizado, resultado no chat, seleção obsoleta recusada, falha de modelo liberando o dono original sem cancelar o registro e recuperabilidade de ambos os registros após restart. Páginas, registro inicial e modelos são controlados; não é UI de seleção renderizada ou prova de qualidade de modelo real.

Evidência em docs/evidence/complete-agent-architecture/operational-recovery-runtime/. Todos os critérios integrais de 7.3–7.5, entrega/UI, ledger/lifecycle/cancelamento/quit/concorrência, modelos/holdout, três plataformas assinadas/instaladas e desempenho permanecem. 18/55 tarefas, 37 abertas; 124 cenários/63 origens, 10/40/13 e aceite not-attested. Fechamento físico padrão continua false. Rascunhos de planejamento pendentes não foram aplicados.
