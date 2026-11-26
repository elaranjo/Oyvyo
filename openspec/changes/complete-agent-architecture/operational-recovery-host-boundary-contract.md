# Fronteira de host e liberação da reserva recuperável — 7.4 parcial

## Liberar posse sem cancelar o registro

profile.operational-recovery-release.v1 negocia operational_recovery_release, operação administrativa de posse como operational_storage_release, fora das24 operações com ACK de tarefa. Aceita somente task_id e binding do claim/janela/revisão. Não recebe path, comando, aprovação, provider ou alteração de objetivo. O handler recusa dono normal/finalizado, binding obsoleto e cancelamento anterior à linearização.

Apenas o proprietário de recuperação ainda Suspended é retirado dos mapas de tarefa/cancelamento/escopo e da inscrição de durabilidade em memória. Seu flag volátil impede callbacks antigos; não há chamada de cancelamento/escrita/retenção/exclusão do journal. A linha e seu orçamento ficam disponíveis para outra decisão explícita e novo claim. Pedido repetido após ACK perdido pode confirmar ausência de proprietário, mas token antigo não libera nova admissão do mesmo ID. O handler não libera execução nem cria aprendizado.

releaseOperationalRecovery exige o recibo original de admissão, não procura silenciosamente uma admissão nova pelo ID/janela. Compara esse recibo com o aceito antes do transporte, valida resposta administrativa fechada sem ACK/eventos/contexto injetados e só então retira os caches locais e rejeita respostas de tarefa pendentes. Reply tardio retirado é ignorado. Trabalho de provider sem vínculo de task_id deve ser abortado/drenado pelo controlador proprietário antes de liberar; esta API não afirma cancelar todos os workers ou reverter dados já enviados. Cancelamento posterior à linearização requer consulta/retry; não é rollback da posse.

## Destino físico no host

claimRecoveryDestination resolve a aba ativa da janela fornecida pelo chamador confiável, usando registros reais de janela/view/conteúdo, perfil/partição ativos, lifecycle/revisão, objeto de aba e WebContents originais, geração do documento e sequência de interação. Confere a identidade de sessão nativa da view contra a partição. Origem é derivada do conteúdo atual e da aba registrada; query/path/credencial não integram o snapshot de destino. URL protegida de autenticação e origem não suportada recusam a lease.

Uma reserva por destino, até32, com prazo máximo de cinco minutos, sinal de abort e verificação periódica limitada. Troca de aba/perfil/view/sessão/documento, intervenção, navegação main-frame, fechamento, origem incompatível, callback de chamador inválido ou expiração retiram a lease e seus listeners. Token/callback antigo não retira uma lease nova. A lease física não admite nem libera task nativa e não grava checkpoint; o controlador futuro precisa ligar seus sinais, liberar a reserva nativa adequada e fazer handoff antes da execução normal.

## Catálogo pela fronteira de perfil existente

agent-operational-recovery-list é registrado no main e exposto por listOperationalRecoveryTasks no preload/d.ts. O endpoint recebe zero dados de escopo do renderer. Usa ProfileIpcManager/TrustedBrowserCaller, main-frame registrado, perfil/partição do chamador e lifecycle/revisão antes/depois da espera. Descarte também quando muda cliente/conexão disponível. Resultado passa novamente pelo parser fechado do catálogo.

Janela privada retorna private_context, entries vazias e destination null, sem consultar o journal normal. Falha/corrupção/perfil incompatível não vira catálogo vazio. Perfil normal recebe metadados já minimizados e um snapshot opcional do destino atual, produzido por uma lease física imediatamente liberada. Esse snapshot é consultivo: seleção/retomada precisará readquirir e manter uma lease nova por todas as esperas; a resposta de listagem não autoriza executar. Sem destino físico seguro, o catálogo continua consultável com destination null.

Nenhuma ação de retomada foi exposta ao renderer por este incremento. UI de decisão/entrada, ligação ao runtime e confirmação de entrega ainda são trabalho obrigatório.

## Provas e limites

Três testes Rust adicionais conferem journal/revisão/orçamento inalterados, remoção de proprietário e nova admissão explícita; token antigo incapaz de retirar novo dono, negativa após finalização, binding/cancelamento incorretos e operação administrativa sem ACK/eventos. Dezesseis testes SDK cobrem fluxo positivo, sete respostas adulteradas, cinco recusas pré-transporte, callback antigo diante de admissão nova, negativa nativa e reply tardio. Vinte e cinco testes de lease e quinze de IPC cobrem os vínculos físicos/temporais e autoridade de chamador.

verify_recovery_owner_release.cjs usa SDK/Rust/SQLite/Python/restart reais com consumo de planejamento não zero e modelos descarregados. Confere liberação sem cancelar registro, destino reutilizável, nova decisão/claim preservando budget, token antigo recusado e tarefa oferecida depois de restart. O roundtrip mantém24 operações com ACK e também exerce a administração nova.

smoke_recovery_host_boundary.cjs usa Electron, WebContentsView/sessões/registros, preload e IPC de produção, Rust/SQLite e restart reais. Mostra tarefa normal salva, recusa shell não registrado, não consulta normal em privado, descarta resposta após mudança de lifecycle, retira lease por navegação/troca física de aba e recusa uma view privada deliberadamente rotulada como normal. O registro operacional fica idêntico. É montagem de componente com páginas/registro inicial de fixture, sem chat/executor de recuperação ou modelo real.

smoke_recovery_catalog_main.cjs usa o bootstrap/main/React/preload reais do checkout, consulta o catálogo normal/privado, fecha/limpa/reabre privado e encerra o sidecar normalmente. Confirma a instalação da rota no main; não exercita decisão/restauração do agente nem uma UI de recuperação nova. Pacote instalado, outros sistemas, qualidade de modelo e desempenho continuam sem atestado.

## Continuação obrigatória

Conectar decisão explícita e lease duradoura à admissão, aquisição de observação/evidências, avaliadores independentes reais, fornecimento seguro de informação removida, finalização, handoff ao runtime da mesma tarefa e entrega/terminal confirmado. Publicar estados visíveis sem converter limitação/erro em vazio, sucesso ou cancelamento durável indevido. Completar cancelamento/timeout/quit/renderer ausente/concorrência em todas as fases e todos os demais critérios de journal/ledger/modelos/distribuição.18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested; main físico false, planejamento pendente não aplicado.
