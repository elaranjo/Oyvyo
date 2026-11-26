# Reconciliação de escrita incerta da finalização — 7.4 parcial

## Resultado

A admissão suspensa agora conserva uma intenção transitória de escrita antes de chamar o journal. Ela contém somente scope, revisão e SHA-256 esperados do checkpoint minimizado, digest do estado/fonte vivos e planejamento consumido. O tipo interno FinalizationSnapshot é compartilhado por dois campos distintos: finalization_write é intenção, durable_finalization é readback confirmado. Nenhum deles autoriza execução, restaura aprovação ou persiste esses metadados no journal. O limite é o teto existente de tarefas vivas.

A intenção é instalada apenas depois de validar seleção/avaliações/minimização, storage/posse/cancelamento e ler a claim atual. A linha precisa ainda ser a claim exata ou o checkpoint idêntico já comprometido por um retry. Um commit divergente contra uma linha já avançada é recusado antes de substituir a intenção original. Erro do save ou do primeiro readback conserva a intenção; readback exato promove os metadados confirmados e retira a intenção, seguindo a instalação viva anterior.

## Leitura independente decide a limpeza

A administração pela fonte original mantém as guardas de perfil, destino, dono suspenso e orçamento. Com intenção ainda não confirmada, sua leitura independente admite somente dois resultados:

- A claim original continua exata em revisão/hash/orçamento: devolve stage admitted e retira somente o dono gated. Isso vale após aborto de escrita e também se uma nova observação dedicada ocorreu sobre essa claim intacta; nenhuma execução comum foi aberta.
- A revisão e hash esperados da finalização estão presentes: exige também snapshot vivo/fonte/planejamento exatos da intenção e devolve stage finalized. Essa leitura é a confirmação; intenção sozinha não comprova gravação.

Linha ausente, corrupta, ambígua, com hash diferente mesmo na revisão esperada ou com outra revisão não produz sucesso vazio. Dono avançado, orçamento alterado, falta de intenção, revogação/cancelamento ou fonte de outra claim recusam a retirada. Um readback anteriormente confirmado continua exigindo seu registro exato; não é rebaixado para claim antiga após regressão de dados. A limpeza não grava/cancela/apaga journal, aprende sucesso, repete ações/inferências ou restaura orçamento. Permanecem os24 contratos de operação com ACK e a capacidade administrativa anterior, sem mudança de schema público.

Retry exato depois de escrita abortada ou efetivada sem primeiro readback pode concluir a instalação viva sem revisão duplicada. Uma retomada explícita posterior usa catálogo atualizado, outra claim e observação atual. O handle do SDK anterior não retira essa nova tentativa.

## Provas

Oito testes Rust novos cobrem aborto real do UPDATE por trigger SQLite, erro determinístico depois do save e antes do primeiro readback, objetivos pending/complete, classificação admitted/finalized por leitura independente, snapshot/intenção ausentes ou alterados, registro ausente/corrupto/diferente na mesma revisão, retry divergente preservando a intenção original, retry exato sem revisão duplicada, nova claim e nova observação dedicada sobre claim intacta. O erro entre save/readback usa hook cfg(test); não é injeção desse intervalo num processo de produção.

`verify_recovery_write_failure.cjs` usa SDK/processo Rust/SQLite/Python/restart reais. Depois da admissão e avaliação de fixture, um trigger SQLite rejeita o UPDATE da finalização. O core permanece Suspended; leitura independente confirma payload/hash/revisão e backup inalterados. O handle original retira o dono; remover a falha permite readmissão e finalização na mesma sessão, sem o handle antigo atingir o novo dono. A fixture inicial não consumiu ações/planejamento (contadores0); o orçamento não nulo consumido é coberto pelos testes Rust e componente abaixo. Não há inferência ou execução de browser neste probe.

`smoke_recovery_write_failure.cjs` passa por ChatPanel/RecoveredMessageBody/preload/IPC por perfil/lease/chat/runtime/ActionAgent/HumanInteraction/DOM/CDP/Rust/SQLite/restart reais. Além das variantes de perda consecutiva de ACK e entrega anteriores, rejeita o UPDATE da finalização depois da admissão de uma tarefa com orçamento consumido. Confere dono removido, journal recuperável/orçamento preservados, nenhuma ação física nova e busy/controle liberados. São quatro Enter trusted nos casos de continuação bem-sucedida; os três casos de admissão perdida, finalização perdida e escrita abortada não acrescentam ações. Modelos/avaliações/aprovações/páginas/foco/registro inicial/inbox e falhas controladas são fixtures declaradas. Bootstrap/main/ciclo privado/shutdown continuam uma prova separada, sem tarefa restaurada ativa ou inferência real.

Evidências em `docs/evidence/complete-agent-architecture/recovery-write-intent/`; snapshot anterior e relatórios históricos preservados. Se a leitura independente também falhar, a retirada segue não confirmada; não se presume rollback. Ainda faltam a matriz integral de I/O, conexão/administração, writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos, reentrada segura de informação removida e testemunho visual/nativo vinculado. Qualidade real/holdout, aprendizado após entrega e assinatura/instalação/desempenho nos três alvos permanecem abertos.18/55 tarefas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested; planejamento original e main terminalWindowCloseEnabled false intactos.
