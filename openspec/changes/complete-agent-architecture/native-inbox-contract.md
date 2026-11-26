# Admissão nativa limitada sem bloquear o reader — 4.7/10.8 parciais

A fila anterior já usava sync_channel(64). Ela limitava quantidade, mas seu send bloqueava o reader quando cheia, impedindo que ele alcançasse cancel/shutdown posteriores. A capacidade negociada `ipc.bounded-admission.v1` identifica a nova admissão não bloqueante. Não confundir com os limites separados do SDK.

O inbox nativo conserva FIFO e reservas independentes:32 pedidos de dados/64MiB codificados,64 controles/1MiB,32 rejeições/64KiB e um shutdown/1KiB. Cada quadro continua limitado a8MiB no parser. Controles são cancel, agent_cancel e operational_storage_release; os demais pedidos usam dados. O item ativo e o quadro sendo lido são adicionais à fila. Esses valores são limites defensivos de quantidade/bytes codificados; não são orçamento calibrado de RSS, heap tipado, CPU, latência ou GPU. Não limitam a tabela de tarefas histórica nem a fila interna do serviço Laya.

Antes de publicar um pedido admitido, o reader registra/aplica sua sinalização de cancelamento sob a mesma exclusão que protege sua entrada na fila. Falta de vaga de dados descarta o corpo e enfileira somente request_queue_full correlacionado, sem executar, registrar inferência, produzir ACK/eventos/contexto de recuperação ou consumir autoridade de tarefa. Não há repetição automática nem reembolso de budget. As mensagens de parser são fechadas; metadados de erro são limitados antes de reter rejeições.

As reservas permitem continuar lendo controles quando dados e rejeições estão cheios. Se controles/rejeições também excederem seus limites, a admissão encerra com request_queue_overloaded, sinaliza cancelamento dos pedidos/tarefas rastreados, descarta os itens ainda na fila e acorda o consumidor. O pedido já selecionado pode estar em voo: seu efeito anterior não é revertido e permanece sujeito a cancelamento cooperativo/resultado incerto. Uma resposta de sobrecarga não é recibo de ação. Não há nova transição de tarefa, replay, aprovação, reset de orçamento ou concessão de perfil.

EOF normal drena o que já foi admitido. Carga/hashing nativo e operações que não cooperam com cancelamento ainda podem atrasar término. Peer que deixa de ler stdout pode bloquear o writer; essa prova não fornece preempção universal de I/O, morte forçada ou liberação GPU imediata. IDs duplicados e todas as matrizes de conexão/protocolo/lifecycle conservam seus critérios próprios; não promover isso a aceite geral.

## Prova

Três testes Rust verificam reservas/FIFO, callback só para admissão aceita, bytes independentes das posições, devolução da capacidade no pop e falha que descarta fila/acorda consumidor.

`verify_native_inbox.cjs` escreve diretamente em stdin, sem a fila do SDK, e exige observar Qwen/llama reais processando antes da rajada. Com64 pings em espera,32 recebem pong e32 são rejeitados sem autoridade; cancel e shutdown ainda são lidos e aceitos, a geração não produz output e o processo sai0 com seu worker ausente. Com65 pings, a reserva de rejeição também esgota: só a falha de admissão é publicada, nenhum ping enfileirado recebe resposta, nenhum output de modelo é aceito e o worker encerra. As duas execuções usam prompt público sintético, sem limpeza emergencial. Os tempos e limite5s pertencem ao harness, não à baseline p50/p95. São duas execuções de mecanismo, não holdout semântico nem três rodadas de todos os cenários críticos.

As regressões SDK/EmbeddedModels/Qwen/ShowUI e o roundtrip Rust são executados no candidato próprio deste incremento. Relatórios anteriores conservam seus hashes. A suíte TypeScript/auditoria e Rust não transformam a prova direta de protocolo em main/UI/entrega de tarefa ou pacote instalado.

Permanecem abertos limites e descarte em todas as fases visuais/Laya/tarefas, carga nativa cancelável, IDs/conexão/writer/morte forçada/descendentes, buffers e memória/sessão prolongada, lifecycle completo e retomada/main/UI/qualidade com modelos reais, além de distribuição assinada dos três alvos.18/55,37 abertas;124 cenários/63 origens,10/40/13 e not-attested. Não aplicar revisão de planejamento pendente nem alterar flags do main.
