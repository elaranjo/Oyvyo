# Contadores próprios da recuperação externa

## Compatibilidade e correlação

`agent.recovery-counters.v1` negocia `include_recovery_counters=true` no envelope. A solicitação exige `include_recovery_context` e ACK operacional. A resposta acrescenta `failure_breakdown` ao contexto correlacionado existente, apenas quando solicitado; os clientes v1 anteriores recebem exatamente a forma anterior. O SDK não envia o novo campo para sidecars sem a capacidade e rejeita uma extensão não solicitada.

O objeto fechado usa schema_version=1 e quatro contadores uint16: total_provider_failures, round_provider_failures, total_proposal_rejections e round_proposal_rejections. As identidades de tarefa/revisão/observação e rodada vêm do contexto/ACK que o contém. Campos de autoridade, schema desconhecido, valores inválidos, campos ausentes, somas incompatíveis ou retrocesso são recusados antes de promover contexto/eventos. Ausência da extensão em cliente antigo significa indisponibilidade dessa divisão, não zero de falhas do provider.

## Semântica e orçamento

O escopo permanece **action_planning**, incluindo a revisão separada de justificativa de repetição. Um erro retornado pela chamada lógica do provider antes de obter proposta utilizável aumenta o contador próprio de provider. Proposta malformada, vazia ou rejeitada no encaminhamento comum aumenta o contador de rejeições. Verificação de efeito/entrega, probes de capacidade, macroplanejamento, resultado operacional e refutação de estratégia não são atribuídos a esses contadores de planejamento.

Uma falha lógica não representa necessariamente uma única tentativa HTTP física: retries internos do transporte têm seus próprios limites. As contagens existentes external_failures e round_external_failures continuam como agregados e conservam os mesmos limites de recuperação; sua soma corresponde às duas categorias com saturação uint16. Os contadores próprios não concedem orçamento, execução ou permissão. Durante a vida da tarefa em memória, nova rodada zera somente os contadores por rodada, preservando os totais; journal/restore continuam no escopo de 7.3/7.4; reformulação de hipótese não os reinicia. O prompt recebe um snapshot identificado no início do pedido e as respostas correlacionadas expõem o resultado atualizado.

## Proposta não é esgotamento nem indisponibilidade

Propostas recebidas que ainda não foram executadas não bastam para liberar ajuda por recuperação esgotada. A elegibilidade usa falhas relevantes, indisponibilidade ou refutação comprovada, em vez de tratar o número de propostas recebidas como prova de esgotamento. Os estados solicitado/proposto/executado/verificado/refutado continuam distintos e guardam sua correlação original.

Uma rodada composta de saídas inválidas do planejador não recebe o motivo de assistência provider indisponível. Esse motivo exige ausência do provider configurado ou falhas próprias compatíveis, sem misturá-las com rejeições do planejador. Essa correção de atribuição não conclui a política completa de assistência de 6.5.

## Provas e limitações

O serviço usa HTTP 503 sintético e saída de ação inválida em casos separados, seguidos de proposta válida: cada caso aumenta somente sua categoria e conserva o agregado. Testes verificam totais após nova rodada, sinais de grounding/efeito/avaliação sem crédito indevido, metadados opt-in e forma legada. Uma regressão impede ajuda baseada apenas em vinte propostas externas não executadas. Casos de esgotamento distinguem diagnóstico de provider e rejeição; a matriz de 360 combinações de execução/efeito também exige contadores próprios intactos.

SDK/parser cobrem negociação, extensão ausente/não solicitada, autoridade extra, somas, saturação, retrocesso e promoção atômica com ACK. O smoke nativo exige a capacidade e confere o consumo dos números pelo runtime real via IPC privado, sem tratá-los como autorização.

Este incremento avança 6.4 e não a conclui. Ainda deve ser fechada a integração de contexto visual em todo o ciclo, incluindo o vínculo/retenção de frames de tentativas visuais executadas usados por justificativas posteriores, além da matriz integrada restante. O cache atual de anterior é promovido pelo host após falha de grounding antes do despacho; um par validado no serviço não prova todos os caminhos do host. Permanecem também a política completa de 6.5, os demais contratos/privacidade/observação/avaliação, journal, qualidade real e distribuição. Nenhum cenário congelado foi reduzido.

Atualização: a integração restante do ciclo/contexto visual foi exercitada em Chromium no incremento `executed-recovery-pair`; `external-recovery-closure-review.md` fundamenta o fechamento de 6.4. A política completa de 6.5 e os demais gates continuam pendentes.
