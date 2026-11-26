# Finalização minimizada e durável da recuperação — 7.3/7.4 parciais

## Duas fases, sem aprovação ou comando antigos

agent.operational-recovery-finalization.v1 negocia a variante recovery de agent_checkpoint, mantendo24 operações autoritativas. A seleção fechada contém binding do claim/janela/revisão, geração/fingerprint atuais, digest/status da avaliação de objetivo e digest opcional da avaliação de efeito. Exige ACK e proíbe dispatch_action_id. Campo de texto minimizado não pode alterar estado, orçamento, comando ou aprovação nativos.

A preparação confere proprietário suspenso, fonte atual, identidade, orçamento preservado, avaliações exatas e informação indispensável. Efeito histórico pendente requer avaliação incerta válida; objetivo anterior a esse diagnóstico já foi invalidado. Informação removida, budget esgotado para continuação ou revisão sem espaço para o próximo CAS bloqueiam finalização; não há dado inventado ou extensão automática. Preparação não grava, muda core ou abre gate.

A projeção prospectiva conserva ledger, contadores e budgets, registra efeito histórico Uncertain e resultado atual do objetivo, remove a expectativa pendente e não cria payload executável. A referência do último attempt permanece como correlação histórica exigida pelo schema; não é uma pending_action viva. Next requirement passa pela minimização do host junto aos textos históricos. O limite compartilhado passa a106 textos para acomodar seus dois campos; projeções comuns mantêm seu limite de produção anterior.

O commit exige hash da preparação, revisão exata e projeção completa, revalida dono/armazenamento/intent de release e grava CAS. Faz readback pelo journal e pelo catálogo do caminho normal existente antes de liberar execução. Informação indispensável removida pelo minimizador impede o commit. Registro bruto de avaliação, quote, DOM/URL/frame e aprovação não são gravados. O gate só é aberto depois dessa confirmação; nenhum modelo ou comando é invocado pela finalização.

## Estado vivo e recibo recuperável

Depois do commit confirmado, o core aceita a decisão, reconcilia os nós novos e entra em Planning, ou Completed quando o objetivo atual foi avaliado como completo. Histórico instalado usa os textos minimizados; marcador antigo de efeito pendente é aposentado como Uncertain no ledger, sem replay ou sucesso causal inventado. Não há aprendizado automático.

O registro durável fica Suspended, com last_delivery/goal reconciliados e nova revisão: ele representa um ponto recuperável, não permissão de execução. Inclusive um resultado vivo Completed continua recuperável após restart até o host confirmar entrega e persistir seu terminal pelo fluxo aplicável. Essa confirmação/entrega no produto ainda é obrigatória; um ACK perdido não apaga o recibo silenciosamente.

Cancelamento após a gravação e antes da instalação deixa o gate fechado e o registro Suspended. Retry exato do commit reconhece a projeção já gravada e instala sem outra revisão. Depois da instalação, retry exato só devolve metadados se seleção, commit, fonte viva completa, escopo, estado, orçamento e registro durável continuam iguais. Mudança de texto, observação/fase, arquivo ou consumo é recusada; nunca reexecuta ação. Cancelamento posterior à linearização pode exigir consulta/cancelamento explícito e não significa rollback retroativo.

## SDK e validação

finalizeOperationalRecovery exige admissão/observação atuais, hashes das avaliações, minimizador e callback isCurrent. Congela seleção/escopo, confere propriedade antes/depois da preparação, de cada texto e do commit, e encaminha abort/timeout por request ID. Resposta dedicada deve corresponder à seleção, fase, revisão, source hash, budget e estado sem ação/URL antigos antes de aceitar ACK/contexto/eventos. Metadados de recuperação só mudam requires_independent_recovery para false no commit; contadores e budgets permanecem preservados.

O SDK retira a admissão ativa e mantém recibos limitados para retry de commit; nova observação, mudança de objetivo/escopo, cancelamento, liberação de perfil ou conexão retiram esses recibos. Chamadas comuns de checkpoint não aceitam a resposta dedicada. Falha de propriedade percebida após commit requer reconciliar metadados; não se afirma reversão de estado nativo já instalado.

Cinco testes Rust adicionais cobrem preparação sem escrita/autoridade; minimização, readback e instalação Planning; Completed sem aprendizado e recibo recuperável; stale assessment/informação faltante/minimização removendo dado necessário; interrupção logo após commit com retry sem nova revisão; ACK obrigatório, CAS alterado externamente, release e cancelamento enfileirado sem ativação. Histórico e avaliações são fixtures.

Vinte e seis testes SDK adicionais cobrem pending/complete com minimização e retry,13 adulterações de commit rejeitadas antes de aceitar a liberação,7 recusas sem commit e4 variantes de metadados. verify_recovery_finalization.cjs roda variantes pending/complete com SDK/Rust/HTTP/SQLite/Python reais após restart: digests/CAS e orçamento preservados, sentinel conhecido ausente do journal, gate liberado após commit, retry idêntico sem nova revisão, retry alterado/fase mudada recusados e cancelamento persistido. Na variante pending, a primeira tentativa nova com modelo local descarregado é debitada duravelmente, sem reset do orçamento ou comando antigo; isso não é prova de qualidade de inferência. Proposta, consentimento e avaliações são declarados de fixture; nenhum comando físico foi despachado. A leitura Python ocorre após o ACK; a ordem gravação→instalação é conferida no código e no teste de interrupção após commit, não medida fisicamente pelo leitor nesse intervalo. O roundtrip exercita a variante nas24 operações.

## Continuação obrigatória

Conectar a recuperação à entrada real do produto: destino/origem validados nos registros Electron, leases e guardas de escopo durante todas as esperas, observação/avaliadores reais, reobtenção explícita de informação removida, host/IPC/UI/runtime e entrega/confirmacão do resultado final com checkpoint terminal adequado. A finalização nativa confia nos IDs/observações fornecidos pelo host; estes probes não comprovam registros Electron, qualidade de raciocínio, UI ou restauração pelo produto. Preservar cenários integrais de journal/ledger/lifecycle/cancelamento/quit/concorrência, modelos reais, pacotes assinados/instalados e desempenho em três alvos.18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested; main físico false e rascunhos de planejamento não aplicados.
