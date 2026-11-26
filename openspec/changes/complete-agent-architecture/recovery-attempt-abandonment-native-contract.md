# Reconciliação nativa da tentativa sem recibo — 7.4 parcial

## Resultado e autoridade

A operação administrativa privada `operational_recovery_abandon` recebe task_id e o AdmissionRequest original completo. Não recebe aprovação, comando, texto de objetivo ou recibo presumido. O resultado fechado contém schema_version, task_id, admission, stage (`not_admitted`, `admitted`, `finalized`), revisão e SHA-256 atuais. Não produz ACK de tarefa, recovery_context ou eventos; permanecem24 operações de tarefa com ACK.

O Rust valida ID, fonte, perfil disponível, revogação e cancelamento. O catálogo existente é lido independentemente: ausência, corrupção, revisão recuperada/ambígua ou disposição terminal não equivalem a sucesso vazio. Sem dono, só retorna not_admitted se a linha ainda corresponde exatamente à fonte original: revisão/hash, objetivo, orçamento, estágio e necessidade de entrada. Não cria claim, binding ou escritor nesse caminho.

Na admissão suspensa, exige fonte original exata, claim durável atual, destino/janela e limites/contadores preservados. Observação/avaliação dedicada ainda suspensa pode ser abandonada; isso não é retomada comum. Na finalização, conserva a fonte original em metadado transitório, além do snapshot existente. Só retira Planning ou Completed se scope, digest de estado, planejamento, fonte viva e revisão/hash duráveis ainda forem exatamente os da finalização. Observação comum, planejamento consumido, nova captura, commit terminal ou dono novo recusam a limpeza antiga. Uma gravação comprometida mas ainda não instalada como finalização viva é conservadoramente recusada, sem fabricar associação.

Antes de retirar o dono, confere posse sob os locks existentes de escopo/cancelamento e verifica cancelamento novamente. Retira tarefa, registros de cancelamento e bindings; não grava/cancela/apaga journal, altera disposição, repete ação/inferência, aprende sucesso ou renova orçamento. Uma cache volátil limitada a32 resultados administrativos permite retry exato somente sem dono e enquanto revisão/hash duráveis continuarem idênticos. Um dono existente sempre exige validação própria; a cache não passa à frente de uma nova claim. Revogação bloqueia retry e aposentadoria do perfil remove seus resultados.

## Provas deste incremento

Nove testes Rust adicionais cobrem antes da admissão, resposta de admissão perdida, finalização Planning/Completed intacta, snapshot/destino/orçamento/registro alterados, cancelamento, revogação, readmissão e callback antigo, falta/corrupção/terminal, cache limitada e contrato fechado/cancelável sem ACK de tarefa. A suíte completa passa com317 testes sidecar e99 core; um teste de modelo real permanece ignorado.

`verify_recovery_attempt_abandonment.cjs` prepara registros pela API SDK existente e transporta a administração diretamente por stdin/stdout no probe nativo isolado. Usa processo Rust/stdin/stdout, SQLite, leitor Python independente e reinícios reais. Suprime uma resposta nativa de admissão, observa timeout de300ms exclusivo do harness e reconcilia com a fonte original. Confere finalizações Planning/Completed, retry, linha/orçamento inalterados e recusa de limpeza antiga contra nova admissão. Páginas e avaliações são fixtures; nenhuma inferência ou ação de browser ocorre. Esse transporte direto não atesta validação/limpeza de ownership do SDK; o incremento posterior recovery-attempt-cleanup-contract.md tem prova própria do SDK/runtime.

Evidências próprias em `docs/evidence/complete-agent-architecture/recovery-attempt-abandonment/`. O snapshot anterior é preservado. A atualização da auditoria é inventário corrente, não revalidação dos smokes históricos para o binário novo.

## Integração restante obrigatória

Limite histórico do incremento nativo: a integração posterior possui contrato e evidência próprios em `recovery-attempt-cleanup-contract.md`; a lista abaixo registra o que ainda não havia sido integrado naquele candidato.

A nova operação ainda não é anunciada em hello nem chamada pelo produto. Antes de anunciar sua capacidade e conectá-la ao cleanup, o SDK precisa criar um identificador opaco limitado antes do primeiro pedido, conservar somente a fonte original, validar resultado/correlação e dono antes/depois da resposta e aposentar a autoridade no handoff ao ciclo comum. A limpeza deve impedir concorrência com o avanço normal e nunca atingir outra tentativa do mesmo ID. O runtime/chat deve usar esse identificador mesmo sem recibo de admissão aceito e esperar chamadas locais ainda em voo conforme o lifecycle existente. A falha da própria administração permanece não confirmada.

Faltam essas integrações e sua prova pela entrada real/renderizada; a perda dupla dos prazos reais do SDK não foi exercitada neste incremento. Reentrada de informação removida, testemunho visual/nativo vinculado e toda a matriz de writers/renderer/crash/lifecycle/quit/concorrência/modelos também seguem obrigatórias. O bootstrap principal com tarefa restaurada ativa, qualidade/holdout com modelos reais, desempenho e assinatura/instalação nos três alvos não foram comprovados.

Nenhum checkbox ou critério de origem é promovido:18/55 concluídas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Planejamento original pendente preservado; main operationalCheckpointsEnabled true e terminalWindowCloseEnabled false.
