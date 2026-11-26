# Confirmação de entrega após recuperação completa — 7.4/8.3 parciais

## Resultado independente e recibo terminal são etapas diferentes

Este incremento trata o caminho em que a observação nova da recuperação já sustenta goal=complete. A finalização nativa deixa o estado vivo Completed e o registro durável Suspended, como no contrato anterior. O runtime agora entrega seu CommittedCheckpoint somente ao callback host onRecoveredTaskComplete; não envia essa prova nativa ao renderer nem inicia captura comum que retiraria o recibo antes da publicação.

Depois de minimizar a interação e atualizar o objeto da resposta na conversa, o chat prepara um recibo opaco associado ao ID da mensagem e SHA-256 exato de seu corpo UTF-8. O host guarda a prova nativa original e o minimizador enquanto mantém sua lease de shutdown/busy. Emite a mensagem pelo canal existente e só marca a publicação quando o envio foi aceito. Não aceita orientação nova numa tarefa cujo loop já terminou: agentTaskActive é retirado durante a espera, e outra tentativa recebe busy em vez de orientação perdida.

## Confirmação do renderer, sem nova autoridade de ação

RecoveredMessageBody é usado no ChatPanel. Depois do commit React, exige ID da mensagem correspondente, texto DOM exato, documento visível e interseção do corpo com a área de exibição, além de ausência de display/visibility/opacity ocultos nos ancestrais. Confere novamente no requestAnimationFrame e após calcular SHA-256 com WebCrypto. Só encaminha messageId/token/textSha256 pelo preload se o corpo corresponde ao hash do host. Desmontagem ou mudança de corpo/referência retira os callbacks; há no máximo duas tentativas por referência, em eventos de visibilidade/foco/interseção, sem loop ilimitado.

É confirmação de entrega ao renderer, não leitura humana, consentimento, raciocínio sobre pixels ou prova do efeito da tarefa. A conclusão do objetivo já precisou de avaliação independente antes do recibo. A checagem DOM não atesta todos os casos de oclusão pelo sistema operacional ou outra view nativa; o smoke confere separadamente que os bounds da view nativa não cobrem o painel.

RecoveredTaskDeliveryStore aceita somente contexto normal ativo, até32 esperas, nonce aleatório de32bytes e payload fechado. O IPC é classificado por perfil e deriva main-frame/shell/contexto pelo TrustedBrowserCaller; token, mensagem, hash, janela, perfil/partição, publicação e atualidade precisam corresponder. Chamadas concorrentes com a mesma referência compartilham uma operação, sem dois commits. Referência do renderer nunca concede comando, aprovação ou extensão de orçamento.

O prazo padrão para o renderer é10s; após um ACK válido, o prazo nativo por request governa o commit. O parent signal aborta a operação no shutdown/cancelamento. Timeout anterior ao ACK não grava: libera a espera e preserva a linha Suspended. O host mantém perfil/partição/lifecycle/revisão, view/conteúdo/document generation, aba ativa, conexão, texto/objeto da mensagem e identidade do controlador; o SDK também consulta a atualidade do chamador durante preparação/minimização/commit. Depois da resposta, retira a referência da conversa. Reinício/erro/parada do sidecar, perfil removido e shutdown limpam as esperas pertinentes.

## Gravação terminal vinculada ao recibo original

agent.operational-recovery-delivery.v1 negocia recovery_delivery opcional de agent_checkpoint, preservando24 operações com ACK. DeliverySelection contém janela, CheckpointScope, revisão e SHA-256 do registro finalizado. É incompatível com dispatch_action_id e com a seleção de admissão recovery. Protocol validation exige payload fechado, IDs/hashes/geração/revisão seguros e ACK.

O Rust confere a finalização original, scope/janela atuais, goal original complete, core Completed, orçamento de planejamento, digest do estado vivo e fonte completa, além do registro durável exato. Um checkpoint comum pelo protocolo não pode persistir esse Completed recuperado sem a prova de entrega. A escrita dedicada reaproveita preparação/minimização/CAS/readback existentes, sem ação, aprendizado, novo dado bruto ou reset de orçamento. O registro passa a Completed e deixa o catálogo de recuperáveis; isso não executa replay.

Prepare exige o registro original Suspended atual. Commit exige expected_revision original. Retry depois de ACK perdido aceita somente a mesma projeção minimizada na revisão seguinte; alteração de texto/prova/escopo/fonte/registro é recusada. Uma nova preparação depois da confirmação não cria revisões adicionais. Cancelamento anterior à escrita e mudança de CAS recusam o commit. Uma confirmação já linearizada não é revertida retroativamente por cancelamento tardio.

## SDK e retries limitados

confirmRecoveredTaskDelivery exige o recibo normal original, capacidade negociada, cache de finalização aceita, janela/geração/escopo/revisão compatíveis e minimizador/guard atuais. Confere a revisão vinculada também no reply, antes de metadados/eventos. Nenhuma avaliação antiga, ação ou URL executável é restaurada.

O SDK conserva até32 commits exatos já minimizados, sem fonte bruta, para retry de metadados por essa API. Um slot incerto não é expulso por outra entrega; um slot confirmado pode ser aposentado por capacidade, caso em que uma repetição tardia deve ser recusada/reconciliada, não repetir gravação ou ação. Alteração de objetivo/observação/escopo, nova admissão/start, cancelamento, liberação de perfil ou conexão retira os caches pertinentes. Este incremento não promete retry automático ilimitado do host nem reconstituição do nonce após restart.

## Provas

Quatro testes Rust adicionais cobrem recibo/goal/scope/orçamento/fonte atuais, preparação read-only, minimização/CAS e Complete terminal, retry idêntico sem revisão nova, commit alterado/recibo forjado/pending/private/release/cancel recusados, ACK/payload fechado e bloqueio do checkpoint comum. Vinte testes SDK adicionais cobrem as duas fases, cache de retry minimizado, capacidade/contexto/abort, oito adulterações de replies antes de metadados, slot incerto e limpeza. Vinte testes do store/IPC cobrem publicação, identidade, perfil/partição/janela/frame, deduplicação, prazo, cancelamento durante commit, guard tardio, capacidade e limpeza seletiva.

verify_recovered_task_delivery.cjs usa SDK/Rust/HTTP/SQLite/restart e leitor Python reais, com planner/avaliações/confirmação do renderer declarados fixtures. Confere recusa do checkpoint comum e hash forjado, prova exata, budget não zero, terminal Completed, retry minimizado sem nova revisão, commit alterado recusado e ausência do registro no catálogo após restart. Não é prova de UI ou modelo.

smoke_recovered_task_delivery.cjs renderiza ChatPanel/RecoveredMessageBody reais, com preload sandboxed, profile IPC, lease Electron, chat/runtime, DOM/CDP, SDK/Rust/SQLite/restart reais. Modelos, páginas, registro inicial e inbox terminal vazio são fixtures. Confere hash UTF-8 com Unicode, commit terminal somente após corpo visível/exato, painel oculto e texto divergente sem commit terminal, expiração preservando os registros, retirada da referência, orçamento preservado e ausência de replay/start/resume comuns. A shell é de componente; os bounds da view nativa ficam fora do painel. Não é uso manual ou bootstrap principal executando tarefa recuperada.

O smoke separado do bootstrap/main/React/ChatPanel real conserva a listagem/seleção e ciclo privado/shutdown, sem tarefa ativa ou inferência real. Evidências em docs/evidence/complete-agent-architecture/operational-recovery-delivery/. Teste real de modelo ignorado não satisfaz qualidade; fixtures não são evidência de desempenho real.

## Continuação obrigatória

O caminho pending/uncertain que volta ao loop comum e só depois completa novas ações ainda precisa da mesma garantia de publicação/terminal, com correlação atualizada de sua conclusão posterior. Não se fecha a entrega integral de tarefas recuperadas por tratar o caminho complete imediato. Também permanecem reentrada segura de informação removida, evidências visuais/nativas vinculadas, posse/ACK de admissão/commit/handoff perdidos, renderer ausente/fechado/recarregado e todas as corridas/teardown, estados/UI/trilha restantes, journal/ledger/modelos/holdout, distribuição assinada/instalada e desempenho nos três alvos.

Em falha ou expiração anterior ao ACK, um dono vivo Completed pode continuar bloqueando nova admissão nesta sessão, embora a linha Suspended siga recuperável após restart. Reconciliação/liberação desse dono finalizado e retomada sem restart continuam necessárias. Se o commit terminal já ocorreu e seu ACK se perdeu, o resultado é incerto para o chamador, sem afirmar que a linha ainda está Suspended ou que ocorreu rollback. O nonce em memória não é outbox durável nem prova de leitura humana.

Permanecem18/55 tarefas concluídas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Fechamento físico padrão false; rascunhos de planejamento pendentes não aplicados.
