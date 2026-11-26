# Retry limitado dos metadados de recuperação — 7.4 parcial

## Resultado

Admissão e finalização já tinham idempotência nativa, mas o SDK não a utilizava automaticamente quando um ACK se perdia. Uma admissão podia ficar instalada sem recibo no host; uma finalização já comprometida recusava uma nova preparação. O SDK agora repete exatamente uma vez após timeout a admissão original ou a fase original da finalização. Não repete comando, aprovação, avaliação, inferência nem captura de página.

O helper privado aceita apenas agent_recovery_admit ou agent_checkpoint, sendo usado exclusivamente pela admissão e preparação/commit de finalização recuperada. Clona o payload antes da primeira tentativa e transporta uma cópia idêntica na segunda. Só um erro de timeout dessa operação permite retry; resposta rejeitada/malformada, abort, conexão trocada, protocol fault, mudança de dono/scope ou guarda física inválida interrompem. Cada fase tem até duas tentativas; não há loop ilimitado, novo prazo global ou orçamento restaurado.

A admissão conserva o token de dono e o scope anteriores; o runtime mantém a lease física e sua vigilância de cancelamento. A finalização conserva seleção, recibo de claim, scope e token de dono e consulta o guard/minimizador originais. Se o ACK do commit se perde, o retry usa o commit já minimizado, sem nova preparação ou chamada do minimizador. Preparação perdida pode ser repetida enquanto o estado ainda é atual; o texto é minimizado somente depois da preparação aceita. São os mesmos contratos/capacidades nativos, sem operação nova; continuam24 operações de tarefa com ACK.

O Rust devolve o recibo da admissão já instalada sem nova claim e o resultado da finalização já comprometida sem nova revisão. Fonte, estado, orçamento, seleção e journal ainda precisam corresponder. As avaliações independentes e o gate de execução continuam obrigatórios. Falha/cancelamento após commit não prova rollback; um contexto invalidado não é revivido para facilitar retry.

## Liberação suspensa diante de ACK antigo

A liberação gated antiga ainda podia limpar caches de uma admissão mais recente se seu ACK chegasse atrasado, embora o Rust já protegesse o novo dono. O SDK agora confere o recibo aceito atual, perfil/aba/janela, revisão/hash do claim e ausência de mutação concorrente relevante antes do transporte, na recepção do ACK e novamente depois da resolução da API. Uma admissão nova ainda aguardando ACK também não é apagada pela limpeza antiga. Leitura e checkpoint da mesma tarefa não se transformam em uma nova autoridade de ação.

Essa proteção complementa `recovered-delivery-owner-release-contract.md`, que trata o dono Completed. A limpeza não usa cancel por ID para substituir posse e nunca rejeita silenciosamente o pedido de admissão de outro dono para esvaziar sua fila. Resposta recusada mantém os metadados pertinentes disponíveis para reconciliação.

## Provas

Onze testes SDK adicionais cobrem três corridas da liberação gated (ACK tardio, troca após a resolução da API e admissão pendente), timeout de admissão com payload congelado apesar de mutação do input original, teto de duas respostas perdidas, preparação/commit de finalização com payload idêntico e minimização sem repetição, guard/abort/dono alterados e resposta inválida sem retry. A suíte SDK passa com860 casos.

`verify_recovery_metadata_retry.cjs` usa SDK/Rust/HTTP/SQLite, leitor Python independente e restart reais; planner, avaliações, recibo de execução e confirmação de renderer são fixtures. Suprime deliberadamente o primeiro ACK nativo de admissão e os primeiros retornos de preparação/commit de finalização. Confere os prazos reais do SDK, payloads idênticos, uma minimização por texto e somente uma revisão de claim/finalização. Além disso, segura o ACK real de liberação gated enquanto uma nova admissão é aceita no mesmo processo e depois entrega a resposta antiga: o novo dono continua ativo e seu recibo permanece no SDK. Conserva as provas anteriores de nova ação, entrega, orçamento, liberação sem gravação, readmissão mesmo sem ACK de liberação, retry administrativo exato e restart sem replay.

`smoke_recovery_metadata_retry.cjs` passa pela entrada de recuperação do chat/runtime, com ChatPanel/RecoveredMessageBody, preload sandboxed, IPC/lease, ActionAgent/HumanInteraction, eventos Enter trusted, DOM/CDP e SDK/Rust/SQLite reais. Suprime as três respostas nativas na primeira tarefa e só depois permite a continuação/ação nova/entrega. Mantém quatro ações nas quatro tarefas iniciais e nenhuma ação adicional na readmissão explícita da tarefa já pronta. As variantes de corpo oculto/divergente e falha de preparação anterior à publicação preservam recuperação e liberam busy/posse. Modelos/avaliações/aprovação, páginas/handlers, foco CDP/inicial, registro de origem, inbox vazio e supressão de frames são fixtures declaradas. O deadline do harness foi ampliado para observar as esperas nativas reais; não é medição de desempenho de modelo.

O bootstrap principal permanece uma prova separada de composição/UI/ciclo privado/shutdown, sem tarefa restaurada ativa ou inferência real. As evidências deste candidato ficam em `docs/evidence/complete-agent-architecture/recovery-metadata-retry/`; relatórios históricos não são reatestados.

## Continuação obrigatória

Dois timeouts consecutivos ainda encerram a tentativa sem inventar recibo. Falta reconciliação explícita posterior se todas as respostas se perderem, ou se o contexto/conexão mudar após claim/commit sem um recibo aceito. A finalização Planning já instalada mas não entregue ao loop também precisa de reconciliação/retirada própria; a liberação gated e a Completed não são substitutos. Recuperação de informação indispensável removida, testemunho visual/nativo vinculado e toda a matriz de writers/renderer/crash/lifecycle/quit/concorrência/modelos permanecem obrigatórias.

Essas provas não demonstram foco OS, clique, raciocínio/qualidade reais, tarefa restaurada ativa no main completo, assinatura/instalação ou desempenho nos três alvos. Permanecem18/55 tarefas concluídas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Main physical window-close false e planejamento original pendente inalterado.
