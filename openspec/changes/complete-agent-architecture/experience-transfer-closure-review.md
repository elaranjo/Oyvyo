# Fechamento da tarefa 7.2 — memória como hipótese

## Critério e prova atual

| Critério de 7.2 | Implementação e prova |
| --- | --- |
| Integrar recuperação/intervenção à memória sanitizada | record_intervention registra somente ação/efeito/fonte grosseiros. assess_completion grava apenas conclusão aceita. checkpoint_recovery_delivery grava recuperação somente após commit/readback da entrega. A prova nativa percorre intervenção desconhecida/humana, checkpoint, restart, continuação e entrega. |
| Preservar humana/desconhecida | O probe chama recordTaskIntervention para ambas as fontes e lê SQLite por Python independente; ambas sobrevivem ao restart e aparecem na hipótese de outra página. Teste Rust unknown_page_change_is_not_persisted_as_a_human_demonstration impede atribuir origem humana ao desconhecido. |
| Tarefa não concluída não aprendida como sucesso | Probe exige memória vazia antes da entrega recuperada e não acrescenta episódio nas duas tarefas de transferência negada/incompleta. Testes L2 recusam episódio sem finish confirmado e linhas legadas inválidas; testes de entrega recusam preparação/cancelamento e verificam falha de escrita/retry. |
| Reutilizar em outra página como hipótese | Mesmo objetivo em different.test recupera episódio de example.test. O corpo HTTP efetivamente recebido pelo planner contém hipóteses e fontes. O resumo agora mantém os seis resultados mais recentes, em ordem, sem finish redundante; um teste verifica resolução tardia depois de oito tentativas. |
| Não pular autorização/verificação | Mesmo com memória presente, deny atual bloqueia proposta; alvo sensível exige ask e resultado sem autorização é recusado. Após consentimento, efeito ausente continua not_confirmed e citação da página antiga não conclui a nova. O probe não forja sucesso dessas tarefas nem cria novo episódio. |
| Sanitização e fronteiras | Os 103 testes atuais do core incluem origem sem credencial/caminho/query/fragmento, inspeção de bytes, vocabulário fechado, leitura legada minimizada, isolamento de perfil e ausência de aprendizagem sem conclusão. Os 388 testes padrão do sidecar incluem isolamento normal/privado e confirmação independente; oito diagnósticos de modelos permanecem explicitamente ignorados. |

## Decisão

7.2 está concluída no escopo acima. A origem unify-agent-verification-and-recovery:7.6 é comprovada. A origem7.5 permanece parcial por abranger também a minimização uniforme da persistência/reentrada de dados da tarefa7.5; o fechamento da memória não promove esse escopo compartilhado.

Não é aceite de autonomia, qualidade semântica real, capacidade de provider, E2E de toda a UI, journal/lifecycle integral, distribuição ou desempenho. O probe usa SDK/Rust/HTTP/SQLite/restart reais, mas planner/avaliações/execução operacional/ACK renderer são fixtures. A intervenção do host é coberta por regressão unitária de runtime, sem alegar gesto humano real no produto principal. Modelos reais e E2E de chat têm gates próprios9.3–9.5, que permanecem abertos.

Aprendizado recuperado é opcional e não possui outbox entre journal e memória; um crash depois do commit da entrega e antes do INSERT pode perder episódio. Retry com dono vivo pode recuperar falha de escrita sem duplicar. Isso não modifica a validade da entrega ou torna uma hipótese fato. Minimização de leitura legada não apaga bytes legados: migração/erasure continuam no escopo próprio de privacidade.

Estado após fechamento:23/55 tarefas concluídas,32 abertas;124 cenários e63 origens preservados;13 origens implementadas/37 parciais/13 sem prova;aceite not-attested. O plano mantém os mesmos objetivos, critérios, modelos, flags e gates externos.
