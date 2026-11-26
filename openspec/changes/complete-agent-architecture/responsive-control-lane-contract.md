# Consultas de controle durante carga/inferência — 4.7/10.8 parciais

O reader validado responde somente a `ping`, `get_status` e
`classify_instruction` sem passar pelo ator ocupado. Status descreve processo e
contratos disponíveis, como antes; não declara prontidão de um modelo. A lista
imutável é obtida na inicialização do mesmo AgentService, incluindo a presença
inicial de profile storage. A classificação continua sendo heurística local.
Nenhuma dessas respostas concede autorização, ACK de tarefa, evento, checkpoint
ou contexto de recuperação. IDs correlacionam respostas que podem chegar antes
de uma operação anterior. Hello e seu evento lifecycle continuam no ator.

AgentService e seus recursos são criados e destruídos em um único thread Rust.
Estado/modelos/readiness efetiva, storage, tarefas, cancel ACK e shutdown mantêm
a fila FIFO original, seus limites e a aplicação de cancelamento pelo reader
antes da publicação. Não há cópia concorrente de tarefa/modelo nem novo executor
TypeScript. Uma consulta rápida não prova que planejamento ou carga progrediu.
O contador de eventos pertence apenas ao ator; consultas sem eventos não o alteram.

Somente o thread chamador escreve stdout. O outbox limita cada frame a 8MiB
mais newline, dados a 32 posições/64MiB e consultas puras a 64 posições/1MiB,
com reserva de shutdown de uma posição/1KiB. Bytes são contados após serialização
limitada; o frame em construção e o frame já retirado pelo writer são adicionais.
Esses limites não são budgets de RSS/GPU ou multiplicadores exatos do heap.
O ator espera espaço de saída sem executar o próximo pedido, preservando
backpressure. O reader nunca espera espaço: esgotar sua reserva fecha admissão,
cancela pedidos rastreados e descarta a saída pendente com erro fechado.
Fechar/falhar o outbox acorda um produtor que espera. Erro ao escrever stdout
cancela operações rastreadas, fecha admissão e aguarda a destruição do ator.

Um peer que deixa de ler stdout ainda pode bloquear a escrita do próprio canal.
Não há garantia de resposta através de um pipe bloqueado, preempção universal
de I/O ou término forçado de qualquer operação. O cancelamento do modelo continua
cooperativo. Storage, inspeção de tarefas, readiness efetiva e novas decisões
continuam podendo esperar pela operação nativa ativa; esta mudança não fecha
responsividade/lifecycle/recursos de 4.7 ou budgets/sessão prolongada de 10.8.

## Prova e limites

O probe direto usa Qwen0.5B e ShowUI reais, pesos/runtime fixados já instalados,
stdin/stdout nativos e prompts públicos sintéticos. O binário anterior deixa
as três consultas aguardando durante inferência observada até cancelamento.
O candidato final repete três cargas ShowUI e três inferências Qwen: consultas
retornam enquanto o pedido ativo e uma inspeção de tarefa anterior permanecem
pendentes; cancelamento entrega falha sem output, a inspeção ordenada só então
retorna e o processo/worker encerram. Um ensaio adicional fecha stdout durante
inferência e exige exit1 com worker retirado. Os prazos são limites de harness,
não baseline p50/p95 nem avaliação de qualidade.

A primeira versão do probe falhou ao aguardar processamento de um prompt maior;
a limpeza por sinal deixou um worker próprio órfão mantendo os pipes abertos.
O erro inicial foi sobreposto pela falha de limpeza e sua causa não é recuperável.
Esse resultado permanece reprovado, com amostra/identidade do processo e retirada
manual limitada ao worker identificado. O probe corrigido preserva o erro original
e tenta cancelamento/shutdown antes de sinais. Nenhuma execução reprovada é
contada como prova positiva. A primeira série aprovada do código intermediário
permanece histórica; o candidato final também prova backpressure do ator.

Nove novos testes Rust verificam equivalência das respostas puras e ausência de
autoridade, exclusão de operações mutáveis, limites de slots/bytes/frames,
backpressure e despertar em close/failure, oversize e saída do ator em panic.
O flood nativo agora usa `agent_get_state` de tarefa inexistente, pois ping
passou a usar a via pura: conserva os 32 admitidos/32 rejeitados e o caso fatal
65, sem confundir a nova via com prova da fila de tarefas.

O bundle Mac é reconstruído em diretório isolado com o mesmo candidato e os
runtimes existentes, sem assinatura/publicação. O smoke distingue texto pelo
main/UI de texto/ShowUI/ONNX pelo controlador de componentes; perfis recebem
cópias de pesos e manifestos já instalados. Não é instalação limpa, download pelo
produto, avaliação semântica geral nem prova de tarefa visual pelo main.
As evidências anteriores continuam com seus hashes e não autorizam o novo binário.

O primeiro setup do smoke de pacote falhou ENOSPC antes de iniciar o app;
foram removidos apenas seu perfil incompleto sem handles e o cache incremental
regenerável do Cargo. A primeira execução efetiva passou main/Qwen/ShowUI, mas
falhou porque o harness supunha que `laya_prepare` devolveria `ready` de imediato.
O contrato existente devolve o estado atual da preparação assíncrona. O harness
agora registra o estado inicial e aguarda `ready` por até45s, falhando em
error/unavailable/timeout; a inferência ONNX e os mesmos goldens continuam
obrigatórios. Isso corrige o ensaio sem promover `loading` a prontidão. As três
rodadas finais são novas e a falha anterior permanece registrada.

Resultados e hashes: `docs/evidence/complete-agent-architecture/responsive-control-lane/validation.json`.
32/55 tarefas, 23 abertas; 18/32/13, 124 cenários/63 origens e `not-attested`.
Windows/Linux, avaliador multimodal, qualidade, desempenho, assinatura e
instalação/upgrade/rollback continuam nos critérios integrais; nenhum modelo,
credencial, gate ou flag de fechamento físico foi trocado.
