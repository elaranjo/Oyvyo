# Avaliação do objetivo durante recuperação suspensa — 7.4 parcial

## Registro vinculado, sem liberação de execução

`agent.operational-recovery-goal-assessment.v1` negocia a variante recovery de `agent_completion_assessment`, mantendo 24 operações autoritativas. Reutiliza o binding fechado de claim/janela/revisão e exige ACK. A tarefa precisa estar admitida/suspensa, com observação posterior ao piso histórico e claim persistente atual; perfil/aba/janela, cancelamento, propriedade e budget são revalidados. A avaliação deve corresponder exatamente a tarefa/revisão/geração/fingerprint atuais, sem action_id histórico.

Reutiliza TaskCompletionAssessment.validate_for: assessor declarado local_reasoning/external_reasoning, evidência atual, status coerente e versão de reconciliação 1. Pending/uncertain exigem requisito seguinte explícito; uncertain admite somente observação. Complete exige citação presente no texto atual e ausência de informação indispensável removida. Somente evidência page_observation está vinculada nesta etapa; hash visual ou de ferramenta sem testemunho correspondente é recusado, sem fabricar capacidade visual. Completar posteriormente a reconciliação por todas as evidências aplicáveis continua obrigatório.

A resposta dedicada agent_recovery_goal_assessed devolve binding, geração/fingerprint, SHA-256 da avaliação tipada canônica, status e estado Suspended. O estado permanece sem URL ativa/última ação executável. O registro completo fica somente em memória, limitado a uma avaliação de até16KiB por tarefa; retry idêntico devolve o mesmo digest e avaliação divergente requer observação nova. Uma observação nova aceita invalida o registro anterior; cancelamento retira também o registro bruto transitório.

Não invoca assess_completion comum, não grava aprendizado ou checkpoint, não muda orçamento, não confirma o efeito histórico incerto nem libera o gate. Complete é o resultado declarado da avaliação corrente do objetivo, não conclusão da tarefa recuperada. A identidade textual do assessor não prova por si que um modelo independente executou: ligar o avaliador real ao host/runtime é trabalho obrigatório restante.

## SDK e provas

assessRecoveredTaskGoal exige admissão aceita e contexto de observação atual, congela a entrada e valida capacidade/binding/status/evidência/requisito antes do transporte. O digest canônico usa a ordem dos campos tipados Rust, incluindo Options nulas e a estrutura dos requisitos/evidências. A resposta é conferida antes de contexto/eventos, inclusive claim, geração, fingerprint, digest, estado suspenso sem autoridade antiga e ACK. Metadados negociados devem preservar recuperação independente, budget e contadores sem inferência. Timeout/abort encaminham cancelamento do request.

Quatro testes Rust adicionais cobrem retry/deduplicação/conflito, invalidação por nova observação, disco inalterado e gate/efeito histórico preservados; informação faltante, citação inventada, evidência obsoleta, hash visual sem vínculo e claim alterado externamente recusados; complete sem transição terminal; ACK obrigatório/cancelamento enfileirado. O histórico Authorized é fixture, sem comando físico de browser.

Dezoito testes SDK adicionais cobrem recibo positivo, onze adulterações de resposta/estado/ACK rejeitadas antes de contexto/eventos e seis recusas anteriores ao transporte (capacidade, informação faltante, visual sem vínculo, geração, janela, abort). São fixtures de contrato, sem raciocínio real.

verify_recovery_goal_assessment.cjs usa SDK/Rust/SQLite/Python reais após restart, com modelos descarregados e budget não zero. Confere digest tipado inclusive Unicode/newline, registro/retry suspensos sem alteração do journal, conflito recusado, observação nova invalidando avaliação antiga, planejamento bloqueado e cancelamento persistido. A origem é planning/suspended; não é prova de efeito físico, modelo, UI ou restauração pelo produto.

## Continuação obrigatória

Completar avaliação independente real do objetivo e do efeito histórico, evidências visuais/nativas vinculadas quando necessárias, reobtenção segura de informação redigida, minimização antes da persistência e contexto/autorização novos antes de liberar execução. Ligar catálogo/decisão/admissão/observação/avaliação ao host/IPC/UI/runtime e validar registros Electron reais de perfil/janela/aba/origem, incluindo corridas/lifecycle/crash e nenhum replay incerto. Todos os critérios integrais de 7.3–7.5 e demais tarefas permanecem;18/55,37 abertas,124 cenários/63 origens,10/40/13,aceite not-attested e terminalWindowCloseEnabled:false. Rascunhos de planejamento não aplicados.
