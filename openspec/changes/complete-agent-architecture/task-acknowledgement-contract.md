# Identidade e estado dos retornos de tarefa

Incremento de 1.2 e da fronteira de perfil. Complementa os contratos de correlação de avaliação e de próximo requisito; não fecha o contrato inteiro do runtime.

## Estado aceito no Node

Os métodos de início, consulta, alteração de objetivo, pausa, intervenção, ajuda, retomada, decisão de ação, autorização, descarte, resultado, avaliação e cancelamento conferem a identidade da tarefa no estado devolvido. O pending request também guarda o task_id para recusar outro estado antes de aplicar seus eventos anexos. Estado de tarefa passa a ter campos conhecidos, status reconhecido, contador u32 não negativo, mensagens tipadas e razão de suspensão compatível. last_action não admite campos de autoridade ou ações desconhecidas.

Os retornos de tarefas aceitam somente os campos declarados no protocolo atual. Autorização positiva exige Executing, negativa exige Failed; resultado/descarte exigem Planning; pausa exige Paused; ajuda exige WaitingForHelp; retomada exige Planning; cancelamento aceita os estados terminais, inclusive uma tarefa já terminada. O início novo distingue chat concluído de tarefa executável em Planning. Consulta de ausência precisa devolver o task_id pedido. Observação recusa contagem de nós negativa/acima da enviada e timestamp negativo.

Esses checks não equivalem a uma confirmação de efeito. Em particular, resultado operacional continua sem concluir a entrega.

## Envelope, eventos e conexão

O cliente valida versão e campos do envelope, separação de response/error, forma da resposta e protocolo de erros. Envelope inválido, lote de eventos inválido, JSON malformado ou frame excessivo invalidam o canal: pedidos pendentes falham, capacidades/cache são invalidados, heartbeat para e novos pedidos ficam impedidos até reinicialização do serviço. Shutdown continua permitido para liberar o processo. Nenhum fallback de execução é habilitado.

Todos os eventos do lote são conferidos antes de atualizar sequência/readiness. Um lote parcialmente válido não promove o serviço. Replies de pedidos já encerrados/expirados não aplicam eventos; dados, erros e exit de um filho substituído não alteram a conexão atual. O início de uma nova conexão descarta buffer parcial e estado de descarte de frame excessivo da conexão anterior. Eventos de tarefa precisam de metadados tipados e task_id compatível com o pedido correlacionado.

## Fronteira Rust

O serviço anuncia `agent.task-scope.v1`. A automação exige a capacidade antes de start/resume. A reutilização de um task_id só é idempotente dentro do mesmo perfil e aba: pedidos em outro escopo são rejeitados sem reatribuir a tarefa. Isso complementa as verificações de escopo já existentes em observe/resume; a API direta de protocolo continua compatível com respostas válidas anteriores, sem habilitar automação em binário sem a capacidade.

## Provas e trabalho restante

A matriz do cliente altera os onze caminhos de estado, incluindo tarefa estrangeira, contagem negativa, status desconhecido, razão inválida, autoridade em last_action e campos executáveis no payload. Outros testes verificam estados conhecidos mas incompatíveis com a operação, envelope adulterado, invalidação do canal, lote de eventos com sequência duplicada, timeout com evento tardio, conexão substituída e crash com frame parcial/excessivo antes da nova conexão. O teste Rust prova rejeição de outro perfil/aba e idempotência do escopo original; o runtime recusa a capacidade ausente antes de startTask/despacho. O smoke com sidecar release atualizado exercita os retornos normais reais, com os limites de modelo/provider declarados.

1.2 continua aberta: nem todos os ACKs operacionais devolvem ação/geração/revisão explicitamente, e isto não substitui sua correlação completa, contratos de recuperação/journal/ferramentas ou provas de comportamento integral. Um request_id não é tratado como prova da semântica do resultado. A fiscalização atual não torna dados do sidecar uma autorização nova nem atesta distribuição instalada ou um provider real.
