# Conclusão comum aguarda entrega durável — 7.4/8.3 parcial

Corrige a reprodução negativa de `recovery-crash-boundaries-contract.md`: a tarefa comum com captura operacional não deve desaparecer da recuperação entre avaliação complete e entrega da resposta ao renderer.

## Contrato

A capacidade `agent.operational-completion-delivery.v1` negocia o campo opcional completion_delivery=true em agent_start e seu ACK. O SDK só solicita esse modo para tarefa normal com janela e rota explícita de automação. O Rust recusa armazenamento privado, janela ausente, rota de chat e troca de modo em tarefa existente. Ausência do campo preserva o contrato legado; um peer sem a capacidade não é atestado por esta correção. O SDK rejeita ACK omitido/falso/inesperado e vincula o modo à janela/perfil originais.

AgentTask conserva ordinary_completion_delivery separado de recovery_finalization. Nenhuma linhagem de recuperação é fabricada. Depois de complete, project_mode conserva o checkpoint como Suspended até project_delivery com confirmação. Commit/readback produz recibo exato de escopo/revisão/hash/orçamento/fonte, conferido pelo SDK contra o proprietário normal negociado. O proprietário Completed fica protegido contra prune até retirada explícita. Falha/cancelamento/lifecycle/release limpam o vínculo SDK limitado.

Os mesmos contratos de recibo e confirmação/retirada são compartilhados com a entrega recuperada, mantendo o nome de protocolo existente. Confirmação exige owner/window/fonte/estado/contadores/revisão atuais, minimização e CAS/readback. Retry exato não altera orçamento nem duplica aprendizado. Retirada sem ACK deixa o checkpoint Suspended e recuperável; retirada depois do ACK reconhece Completed sem outra escrita. Dados/flags de recuperação não são sintetizados para obter essa autoridade.

O runtime entrega o recibo ao callback do host antes de declarar sua resposta pronta; ausência ou falha do callback devolve suspensão e preserva o checkpoint. Main/chat já instala esse callback para todas as tarefas e usa o store de entrega, mensagem/digest/visibilidade e ACK do preload/renderer existentes. Mensagem oculta ou divergente não autoriza checkpoint terminal. A conclusão comum nesse modo não grava experiência de sucesso na avaliação do objetivo: aprendizado sanitizado ocorre somente após confirmação durável de entrega.

## Provas

Cinco testes Rust novos cobrem ciclo normal sem recovery_finalization, confirmação/retry/retirada, retirada sem ACK preservando orçamento, substituição de janela/fonte/contadores/revisão/cancelamento, modo imutável e contrato normal/janela/rota/default legado (alguns casos parametrizados no mesmo teste). SDK:15 casos novos de negociação/ACK, referências de recibo alteradas, separação de linhagem, contextos não elegíveis e limpeza de falha. Runtime: um caso novo de callback ausente; fixture antiga passou a declarar callback em cenários que confirmam handoff.

`verify_recovery_crash_boundaries.cjs` passa agora nas seis fronteiras com SIGKILL real, inclusive goal commit antes do retorno ao host. O navegador sobrevive ao crash; seleção, planner/avaliações/consentimento e parada seguinte são fixtures. Não afirma crash de toda aplicação nem entrega ao renderer só por callback.

`smoke_ordinary_completion_delivery.cjs` chama o controlador normal de chat e renderiza ChatPanel/RecoveredMessageBody fontes em shell de fixture. Usa ActionAgent/HumanInteraction, três Enter trusted no botão real, CDP, SDK/Rust/SQLite e ACK pelo preload/IPC reais. Três cenários: mensagem visível exata confirma e aprende uma vez; mensagem oculta e texto divergente não confirmam/não aprendem e voltam ao catálogo após restart. Não há agent_recovery_admit ou resume nem linhagem falsa. Valida checksum por leitor Python independente, Unicode/digest e zero resultados indevidos. Modelo/planner/consentimento/foco e shell são fixtures; não exercita bootstrap do App ou inferência real.

Erros intermediários preservados: fixture SDK anunciou capacidade duplicada; testes Rust tentaram serializar tipos somente Deserialize e comparar estado sem PartialEq; o primeiro harness de UI herdou uma asserção last_delivery de tarefa recuperada, não aplicável à projeção comum. Corrigidos os harnesses sem reduzir as verificações de modo/recibo/entrega. Relatórios em `docs/evidence/complete-agent-architecture/ordinary-completion-delivery` ligam fontes/compilados/scripts/binário e preservam a reprodução negativa anterior.

## Limites

Corrige a fronteira reproduzida e integra a confirmação comum ao caminho de entrega existente. Não encerra7.4/8.3/9.3, crash de todo App, matriz completa de intervenção/renderer/quit/concorrência, rotas terminais ainda desabilitadas, qualidade com modelos reais, nem assinatura/instalação/desempenho nos três alvos. O gate de fechamento físico padrão permanece false.25/55 concluídas,30 abertas;124 cenários/63 origens;14 implementadas/36 parciais/13 sem prova;not-attested. Sem mudança de specs/planejamento/checkmarks/modelos/flags/budgets, conta/download/commit/publicação.
