# Admissão interrompida e identidade nativa da tentativa — 7.4 parcial

## Resultado e correlação

O SDK envia o identificador opaco criado antes da admissão também como attempt_id na fonte privada. A capacidade adicional `agent.operational-recovery-attempt-id.v1` é exigida para criar uma tentativa no SDK e pela entrada operacional do main; sidecar sem essa negociação não recebe o novo pedido pelo produto. O campo é fechado, opcional para compatibilidade do protocolo legado e validado nas duas direções; produção gera um identificador novo por tentativa e compara seu eco antes de promover ACK/contexto/eventos. Requisições legadas sem identificador continuam suportadas no protocolo inferior; a proteção de identidade nova refere-se ao caminho de produção negociado.

Isso distingue duas tentativas que reutilizam revisão/hash/objetivo/destino depois de uma escrita abortada. A fonte durável pode continuar igual; attempt_id não pode ser reutilizado para identificar outra tentativa. O identificador não entra no journal, contexto de raciocínio, UI ou registro de aprovação e não concede execução. Schema público de tarefa/ACK não muda; permanecem24 operações de tarefa e a administração privada anterior.

## Intenção de claim antes da escrita

O Rust mantém até32 intenções de admissão sem dono instalado, com somente tarefa, fonte original e revisão/hash esperados da claim derivada do checkpoint validado. Não guarda objetivo, comando, aprovação ou checkpoint bruto nessa tabela. A capacidade é recusada antes da escrita quando esgotada; intenções incertas não são evictadas. Trocar a fonte de uma intenção pendente exige reconciliá-la primeiro. Revogação bloqueia uso; aposentadoria do perfil remove as intenções pertinentes.

Depois de validar catálogo/registro, reconstrução, capacidade, destino, escopo e cancelamento, conserva a intenção antes de save. Cancelamento é conferido novamente depois da guarda anterior à escrita. Falha de update ou de readback, ou cancelamento após claim confirmada, deixam a intenção sem instalar tarefa, autorização ou observação reaproveitada. O registro continua recuperável; não se presume rollback.

Retry com fonte completa idêntica pode instalar o dono suspenso a partir da claim já presente se leitura independente e leitura pelo writer confirmarem a revisão/hash esperados e metadados preservados. Não salva uma segunda claim, renova orçamento, restaura regras/aprovação, instala ação ou dispensa a nova observação dedicada. Instalação bem-sucedida retira a intenção e passa a posse ao contrato anterior de admissão.

## Administração sem dono vivo

A limpeza pelo handle original também funciona quando não há AdmissionReceipt nem tarefa instalada. Exige perfil disponível e registro existente válido. Intenção original + claim esperada exata confirmam stage admitted; fonte original intacta confirma not_admitted. Ausência/corrupção/ambiguidade ou divergência não vira sucesso vazio. Nenhum desses resultados escreve ou apaga journal. Cache de resultado exato é limitada e só vale enquanto revisão/hash continuarem atuais.

Ao reconciliar um resultado antigo, só é removida a intenção cuja fonte inteira, inclusive identidade, corresponda. Resultado antigo não limpa outra intenção depois de rollback. Se já houver dono, o caminho do dono atual prevalece; fonte de outra identidade é recusada mesmo com a mesma revisão/hash originais. A retirada antiga não cancela a nova tarefa por ID.

## Provas e limites

Oito testes Rust adicionais cobrem interrupção antes/depois do primeiro readback da claim sem instalar dono, retry exato com apenas uma claim e orçamento/autoridade preservados, aborto real do UPDATE, duas identidades sobre a mesma fonte durável, cache antiga sem remover intenção nova, identidade fechada/legado sem campo, divergência/ausência/corrupção, capacidade/revogação/aposentadoria, cancelamento rechecado antes de save e dispatcher tipado com admissão rejeitada seguida de administração sem ACK/contexto/eventos. As interrupções de readback/instalação usam hooks cfg(test), não falha provocada nesses pontos num processo de produção.

Cinco testes SDK adicionais conferem identidade enviada/eco aceito, substituição na admissão/administração recusada antes de promoção/limpeza, negociação ausente sem despacho e identidade nova ao retomar a mesma fonte após not_admitted.

`verify_recovery_admission_failure.cjs` usa SDK/processo Rust/SQLite/Python/restart reais. Um trigger recusa a escrita da claim; a fonte e o backup ficam inalterados e não há dono vivo. A limpeza confirma not_admitted. Uma nova tentativa na mesma sessão usa a mesma fonte durável com outra identidade; um pedido antigo enviado diretamente ao protocolo nativo é recusado e o novo dono segue Suspended. A finalização posterior e restart passam, e os identificadores estão ausentes do registro. Páginas/avaliações/trigger são fixtures; contadores usados iniciais0 declarados, sem inferência/browser.

`smoke_recovery_admission_failure.cjs` acrescenta a falha real do UPDATE da admissão à cadeia renderizada ChatPanel/preload/IPC por perfil/lease/chat/runtime/Rust/SQLite, com os demais casos de continuação e ActionAgent/HumanInteraction/CDP anteriores. O orçamento original já consumido e a linha original (Active ou Suspended) ficam intactos, sem instalar dono ou executar nova ação; busy/controle são liberados. Permanecem quatro Enter trusted nos casos bem-sucedidos, e as variantes de ACK perdido, finalização abortada e admissão abortada não acrescentam ações. Modelos/avaliações/aprovação/páginas/foco/registro inicial/inbox e falhas são fixtures declaradas. Bootstrap principal/catálogo/UI/ciclo privado/shutdown seguem como prova separada sem tarefa restaurada ativa ou inferência real.

Evidência em `docs/evidence/complete-agent-architecture/recovery-admission-intent/`; snapshot anterior preservado e relatórios históricos não reatribuídos. Leitura independente indisponível mantém a retirada não confirmada. Toda a matriz de conexão/administração/writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos, reentrada segura de informação removida e testemunho visual/nativo vinculado permanece obrigatória, assim como aprendizado após entrega, qualidade/holdout reais e distribuição/desempenho nos três alvos.18/55 tarefas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested; planejamento original e main terminalWindowCloseEnabled false intactos.
