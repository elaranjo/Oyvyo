# Recuperação e resultado operacional

O caminho ativo exige `agent.recovery-context.v1` e `agent.action-result.v2`, além dos contratos de tarefa/avaliação já negociados. A API anterior permanece disponível para pedidos sem as extensões; a automação exige as capacidades novas antes de start/resume.

## Recuperação

`include_recovery_context: true` solicita no envelope um RecoveryContext v1, junto de `include_task_acknowledgement: true`. Pedir recuperação sem ACK correlacionado é erro de protocolo. O contexto acompanha operações de tarefa bem-sucedidas e deriva do estado efetivo Rust. Não contém página, objetivo, valor de formulário, estratégia em texto livre, imagem ou credencial.

Campos: schema_version, task_id, objective_revision, observation_generation, counter_scope, recovery_round, round_local_failures, round_external_attempts, round_external_failures, total_inference, external_status, last_inference_failure, assistance_reason, requires_independent_recovery, repeated_without_progress, execution_failures, action_budget_used, action_budget_limit e help_eligible. counter_scope é `action_planning`: os contadores não incluem chamadas de avaliação feitas fora do planejador de ações.

Os enums distinguem estratégia proposta, executada, verificada/refutada e indisponibilidade/falha de provider. total_inference contém local_attempts/local_failures/external_attempts/external_failures/invalid_outputs. Rodada é u32, contadores de inferência são u16, sinais/falhas de execução são u8 e orçamento é u32. O cliente verifica todos os campos, enums, vínculo ao ACK, limites, relação dos contadores de rodada com totais e preservação dos totais/orçamento/rodadas aceitos. Uma rodada nova pode reabrir sua janela limitada sem apagar acumulados.

A conferência ocorre antes dos eventos e da adoção do contexto. O getter devolve cópia defensiva; consulta de tarefa desconhecida não estabelece propriedade. Troca/invalidação do serviço limpa os contextos da sessão. Decisões recebem esse snapshot tipado, e o runtime registra apenas códigos e números permitidos no diagnóstico. help_eligible descreve a política Rust corrente e não concede permissão para executar uma ação. A política completa de assistência/recuperação e sua avaliação continuam em 6.x.

## Proposta e execução

O pedido de resultado v2 envia result_version=2 e execution_status explícito. success é verdadeiro somente para succeeded; dispatched/failed/unknown têm success=false. Versão desconhecida, estado contraditório ou proposta alterada são rejeitados antes de consumir a ação pendente. O resultado precisa coincidir com toda a proposta Rust: ID, tipo, alvo, coordenadas, valor, thought e dependência de efeito, além da geração. A rejeição preserva a ação pendente para reconciliação; um resultado aceito consome a ação uma vez.

No caminho visual, a proposta visual_ground fica preservada. O Electron cria uma cópia para resolver e despachar o clique; informa ao Rust o resultado da proposta original, incluindo effect_dependency. A operação de grounding pode produzir um clique concreto sem reescrever retrospectivamente o que o Rust autorizou. A trilha de execução continua registrando a ação concreta; sucesso operacional não confirma efeito ou entrega.

Ações não finais exigem expected_outcome textual, não vazio e limitado a 160 caracteres Unicode. O cliente confere esse campo e o runtime recusa/descarta uma proposta inválida antes do despacho, sem criar um critério alternativo a partir do comando. O parser Rust já exige thought e diferença lexical mínima em relação ao comando/entrada. Essa heurística não atesta a qualidade semântica de toda expectativa; o aceite integral de 5.1 continua aberto.

## Evidência e canal

Efeito aceita somente page_observation e visual_reasoning_model. As referências estruturadas de antes e depois são obrigatórias; um rótulo visual não pode substituí-las. Rust confere o fingerprint posterior na observação corrente. Os nomes antigos presentes apenas nas fixtures do core foram alinhados à fonte ativa. Estado incerto mantém sua explicação obrigatória e não vira sucesso.

Handshake confere campos, readiness e capacidades textuais únicas. Propostas devolvidas pelo cliente conferem o schema da ação, incluindo campos de autoridade desconhecidos. Evento de lifecycle error invalida o canal; uma ação já resolvida no transporte também é recusada se a conexão ficar inválida ou for substituída antes da aceitação assíncrona. Nenhum desses casos habilita outro controlador ou repetição automática.

## Limites de conclusão

Este contrato torna explícitos dados e guardas. Não implementa o ledger genérico de hipóteses, recuperação comum de todas as saídas, elegibilidade completa de ajuda, reconstrução durável ou ferramentas nativas. Os contadores não medem qualidade do modelo. Avaliações reais, distribuições instaladas e cenários normativos continuam nas tarefas que lhes pertencem.

## Falha antes do despacho — common-recovery v1

A automação ativa exige `agent.common-recovery.v1`. `agent_set_strategy` aceita o relato opcional `recovery_failure`: kind (`completion_unavailable`, `grounding_unavailable` ou `incompatible_target`), dispatched=false, action_id, objective_revision, generation e observation_fingerprint. Sem esse relato, o contrato anterior de atualização de estratégia continua disponível. O relato não é uma autorização nem prova durável de despacho: é uma afirmação do host no ramo onde nenhum comando foi enviado. Resultado desconhecido após despacho não pode ser tratado por esse caminho.

Rust verifica a observação atual, proposta/expectativa pendentes, estágio, ledger aberto e perfil/aba. Conclusão indisponível exige proposta finish em Planning; grounding exige visual_ground e alvo incompatível exige ação pendente em Executing/WaitingApproval. Campos desconhecidos, kind inválido, dispatched=true, referência obsoleta, tentativa já registrada como despachada/operada ou duplicação são rejeitados antes de alterar estado/estratégia/contadores. O ACK operacional inclui a ação/geração do relato.

Aceitação encerra a proposta uma vez, remove autorização e expectativa pendentes e retorna a Planning, preservando objetivo/revisão, observação, rodada e orçamento consumido. O ledger ganha apenas motivo codificado: nenhum estado operacional, resultado, efeito ou impacto é inventado. Grounding indisponível aumenta ausência de progresso e exige investigação independente, sem contar erro do planejador/provider externo nem refutar estratégia não executada. Proposta final sem avaliação e alvo incompatível seguem os reparos de planejamento da política comum.

No Electron, falha/saída inválida de grounding tenta revalidar página/escopo/atividade humana. Contexto alterado descarta a proposta e reobserva, sem consumir falha de modelo; cancelamento continua terminal. Contexto atual envia relato tipado, sem mensagem bruta de exceção, coordenada antiga, resultado fictício ou clique. O alvo de texto incompatível usa o mesmo relato atômico em vez de descartar e atualizar estratégia separadamente.

A política Rust reúne inferência, parsing, decisão vazia, finish/enqueue inválidos, dependência de efeito, repetição e efeito não confirmado. A comparação de repetição ainda não abrange toda identidade material exigida em 6.1. Avaliação proativa indisponível sem proposta de ação e todos os caminhos dos adaptadores ainda precisam de reconciliação completa em 6.3; ciclo externo e elegibilidade de assistência continuam em 6.4/6.5. Esta extensão não conclui essas tarefas nem comprova provider/modelo real ou retomada após crash.

## Extensão common-recovery v2

`agent.common-recovery.v2` mantém os três relatos v1 e acrescenta target_deferred e goal_assessment_unavailable. A automação exige v1/v2 antes de iniciar/retomar, e o cliente não envia os tipos novos a um sidecar que só anuncia v1. O relato continua declarando dispatched=false; não é usado para desfazer um despacho ou efeito desconhecido.

Target_deferred corresponde a uma proposta pendente em Executing/WaitingApproval, como os demais relatos antes do despacho. Ele encerra essa proposta e aumenta ausência de progresso sem registrar falha de inferência nem refutar estratégia ainda não executada. Coordenadas sem grounding usam incompatible_target; coordenadas inválidas retornadas pelo grounding usam grounding_unavailable.

Goal_assessment_unavailable exige action_id nulo, Planning e ausência de ação, efeito ou finish pendentes. O Rust aceita uma vez por identidade de revisão/geração/fingerprint atual. O ACK mantém ação/geração de ação nulas, vinculando a observação e revisão normalmente. Não há criação/encerramento de tentativa no ledger, consumo de orçamento de ação, reset de rodada, alteração de efeito verificado, contador de falha do planejador ou pedido automático de ajuda. O sinal de ausência de progresso chega à política comum, que permanece responsável pela próxima decisão. Relato duplicado, ação inventada ou trabalho ainda pendente são rejeitados antes de mutação.

Cancelamento após o retorno de avaliação de efeito/conclusão é verificado antes de publicar resultados ou relatar recuperação. Mudança de observação invalida a proposta e reobserva, sem delegar ao classificador Laya a autoridade de encerrar a tarefa. A revisão de saídas e seus testes está em recovery-exit-review.md. As pendências de encaminhamento descritas no incremento v1 são superadas por v2; as políticas completas de diagnóstico, ciclo externo e ajuda permanecem nas tarefas 6.1/6.2/6.4/6.5.

## Atribuição externa após execução e avaliação

O incremento de 6.4 em external-recovery-attribution-contract.md substitui a atribuição baseada apenas no status global. Só a própria tentativa externa, correlacionada à ação/observação/escopo e com resultado operacional explícito, pode ser promovida a executada e depois verificada/refutada. Efeito/impacto incertos não constituem refutação. Grounding indisponível/adiamento que encerra proposta externa antes do despacho retorna a Requested sem falha de planejamento externo. IDs de proposta usam sequência por tarefa, preservada durante revisões de objetivo; relógio/geração não são usados como prova de unicidade. Isso não implementa persistência durável da identidade nem fecha a integração visual restante de 6.4.
