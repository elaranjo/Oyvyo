# Retirada após commit e antes da instalação viva — 7.4 parcial

## Lacuna e resultado

O incremento `recovery-attempt-cleanup-contract.md` cobria dono gated e finalização Planning/Completed instalada. Uma interrupção entre readback durável e instalação da finalização viva deixava o core Suspended com o recibo antigo de claim: a linha já estava na revisão seguinte e a limpeza gated corretamente recusava. Esse intervalo agora pode ser reconciliado por um testemunho transitório criado pelo próprio Rust, sem inventar recibo, instalar execução ou gravar outra revisão.

Antes da escrita, o Rust calcula digest do estado suspenso, fonte viva e planejamento consumido. Depois do save/CAS e de readback exato da linha minimizada, conserva na AdmissionContext somente scope, revisão/hash duráveis e esses metadados. O testemunho é limitado pela vida e pelo teto existente de tarefas vivas; não contém objetivo, conteúdo, comando ou aprovação e não entra no journal. A tarefa continua Suspended; nenhuma flag de autorização ou execução é aberta por conservar esse testemunho.

`operational_recovery_abandon` mantém fonte original e guardas existentes. Quando o dono ainda está gated e possui esse testemunho, confere novamente o dono suspenso, destino/janela, estado/fonte/planejamento, orçamento e uma leitura independente do catálogo. Revisão deve ser claimed_revision+1 e hash exatamente o confirmado no readback. Só então retorna stage `finalized` e retira o dono sem alterar journal, disposição ou orçamento. Aqui `finalized` descreve a gravação durável, sem alegar instalação viva ou execução. A forma do protocolo/capacidade e as24 operações de tarefa permanecem iguais.

O SDK já admite stage finalized na revisão original+2 quando sua admissão aceita ainda está gated. Um novo teste confirma essa transição administrativa sem checkpoint, planejamento ou cancelamento emitidos. Continuam valendo identidade opaca anterior à admissão, conexão/encarnação atuais, bloqueio de operações em voo, piso do estágio aceito e aposentadoria síncrona da autoridade no handoff.

## Retry e recusa conservadora

Retry exato de commit continua verificando checkpoint minimizado/CAS/readback, sem nova revisão, ação, avaliação ou orçamento. Se outro cancelamento voltar a ocorrer no mesmo intervalo, o testemunho continua idêntico. Quando o retry finalmente instala Planning/Completed, a AdmissionContext é aposentada e a finalização viva assume suas guardas anteriores. Cleanup exato sem dono usa somente a cache administrativa limitada e a linha durável ainda atual.

Testemunho ausente, estado/fonte/orçamento/destino alterados, linha modificada/ausente/corrompida, cancelamento da própria limpeza ou perfil revogado recusam a retirada. Uma nova claim nunca é retirada pela fonte antiga, mesmo quando existe resultado administrativo em cache. Revisão aparentemente compatível sem testemunho nativo não prova a associação. Falha de escrita ou interrupção antes de readback confirmado não cria testemunho e continua não confirmada; não se alega rollback nem retirada universal de toda falha de I/O.

## Provas e limites

Seis testes Rust adicionais injetam cancelamento da requisição após readback no hook de teste já existente. Cobrem objetivo pending/complete com core ainda Suspended, fila/registro de cancelamento/bindings retirados sem escrita, snapshots/linha/testemunho inválidos, repetidas interrupções idempotentes sem abrir execução e recusa de fonte antiga após nova claim. O teste pelo dispatcher usa requisição real tipada de checkpoint que retorna AgentRejected, seguida da administração tipada; o resultado não carrega task_acknowledgement, recovery_context ou eventos. O teste existente de retry exato após interrupção também permanece válido.

A injeção é determinística no teste Rust; não é falha provocada no processo de produção, modelo real ou execução OS. Os probes SDK/Rust/SQLite/Python/restart e o componente renderizado ChatPanel/preload/IPC/lease/chat/runtime/ActionAgent/HumanInteraction/CDP são regressões do candidato corrente. Suas páginas, modelos/avaliações, aprovações, foco e supressão de respostas continuam fixtures declaradas; a perda de resposta de commit no componente acontece com a finalização viva já instalada, não substitui a injeção nativa deste intervalo. O bootstrap principal é uma prova separada de catálogo/UI/ciclo privado/shutdown, sem tarefa restaurada ativa ou inferência real.

Evidências em `docs/evidence/complete-agent-architecture/recovery-durable-readback/`. O snapshot anterior é preservado; relatórios históricos não são reatribuídos. Permanecem falhas antes do readback confirmado, conexão/administração, reentrada de dados removidos, testemunho visual/nativo vinculado e a matriz integral de writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos. Qualidade real/holdout, aprendizado após entrega, assinatura/instalação e desempenho nos três alvos continuam abertos.18/55 tarefas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested preservados; planejamento original e main terminalWindowCloseEnabled false intactos.

## Sincronização do smoke principal

A primeira execução deste candidato falhou na checagem única de visibilidade completa do painel, antes de testar o ciclo privado; o log foi preservado como main-initial-visibility-failure.log. O smoke agora aguarda a mesma condição estrita de painel inteiro dentro da janela, objetivo presente e botão habilitado, e repete as asserções antes de prosseguir. Não adiciona pausa fixa, força visibilidade ou reduz a condição. A execução posterior passou no main real, incluindo as duas sessões privadas e shutdown; isso não acrescenta tarefa restaurada ativa ou inferência à prova.
