# Efeito e entrega terminais sem documento posterior — 8.2 parcial

## Consumo e avaliações separados

`agent_assess_window_close`,22ª operação reconhecida, exige `agent.terminal-window-assessment.v1` e ACK. O pedido fechado liga schema, escopo anterior, ação/digest, hash da observação terminal, fato closed atribuído pelo host e uma decisão de efeito ou entrega. Não aceita URL, texto de página, imagem, citação ou geração posterior inventada. Hash/fato físico precisam coincidir com o registro terminal imutável da mesma tarefa.

Efeito exige avaliador local/externo ou invalidação runtime estritamente incerta. Incerteza requer código tipado, sem texto refletido; confirmação exige fechamento nativo comprovado. A primeira avaliação aceita consome a ação autorizada/admitida exatamente uma vez, registra operação succeeded se a janela/view foram destruídas ou unknown nos demais casos, e guarda efeito/impacto separadamente. Não deduz falha física de ausência de confirmação. A correlação/proveniência anterior é preservada, valores/thought da ação são removidos do histórico e nenhuma URL de resultado é inventada. DOM/alvos e conteúdo anterior são aposentados; ficam apenas os metadados históricos necessários ao ACK e o testemunho terminal. Ledger não recebe geração/fingerprint de página posterior fictícios.

Entrega é outra decisão, admitida somente após efeito aceito. Complete exige fechamento físico, efeito confirmado e avaliação própria do objetivo original por raciocínio; o impacto não substitui essa avaliação. Pending exige próxima entrega/passo explícitos e limitados. Uncertain admite apenas investigação observacional quando informada; runtime_invalidation só pode produzir uncertain. Campos nullable têm presença obrigatória na desserialização Rust e validação TS, sem confundir campo ausente com null.

Complete termina a tarefa. Pending/uncertain suspendem com native_scope_reconciliation, preservando tarefa, ledger e orçamento; não solicitam ajuda automaticamente nem reabrem mutações da página anterior. As rotas comuns continuam bloqueadas pela reserva terminal. Retomar exige contexto novo reconciliado por integração própria, não replay da ação incerta. O motivo novo só é aceito no SDK com a capacidade negociada.

## Idempotência e fronteira SDK

Repetição exata da avaliação de efeito antes da entrega ou da decisão final recupera o recibo sem consumir nova ação ou alterar contadores. Mudança de evidência/veredicto/contexto e retorno à fase anterior são recusados. Cancelamento explícito impede reuso. O SDK confere família, schema/campos, escopo, hashes, decisão, operação e fase antes de ACK/cache/recovery/eventos e novamente na API pública. Seu estado limitado de fases recusa ACK atrasado de registro/efeito depois da entrega; não retém texto da próxima entrega nessa expectativa. Cópias defensivas preservam os objetos fornecidos pelo chamador.

## Provas

Vetores Rust/TS conferem canonicalização e esquemas; testes cobrem ausência de fechamento, avaliador indevido, campos faltantes/extras, incerteza e próxima entrega inválidas. Serviço Rust verifica consumo único, ledger/proveniência sem valores, limites preservados, conteúdo/alvos aposentados, rejeição de falso complete, efeito/impacto separados da entrega e retries/cancelamento. Testes SDK adulteram recibos/família/fase/ACK/capacidade e entregam ACKs antigos após decisão final.

O round-trip SDK/sidecar cobre22 operações. O smoke Electron/Rust acrescenta quatro variantes: complete, pending com síntese originalmente solicitada ainda ausente, uncertain com janela viva e uncertain apesar da destruição física. Só complete conclui; as demais suspendem, sem página posterior. Admissão, registro, consumo e avaliações Rust são reais; planejador, aprovação, pedido físico de fechamento e veredictos dos avaliadores são fixtures do host. Não houve inferência real de avaliação, chat/executor de produção, app.quit, beforeunload OS real ou persistência atestados.

## Integração obrigatória restante

Ligar coleta/avaliações ao executor/chat de produção, com contexto/objetivo/evidência correntes e avaliadores independentes capazes. Coordenar fechamento normal/privado, proteção limitada da reconciliação antes de drenagem/shutdown, ausência de renderer e cancelamento/quit concorrentes. Persistir recibo terminal sanitizado normal antes de encerrar o sidecar; privado permanece em memória. Implementar retomada/reobservação do escopo suspenso sem repetir resultado incerto. Este incremento é em memória: não grava checkpoint/experiência e não fecha journal7.3–7.5, qualidade real, UI ou distribuição. Não liberar close-window na descoberta antes dessas guardas e provas. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested.

Um veredicto de fixture não atesta interpretação correta de objetivos arbitrários. A ligação de produção deve avaliar o pedido original e respostas/arquivos efetivamente entregues; fechamento não pode substituir prova de outra entrega. Continuação útil por raciocínio/contexto retido ou nova associação de browser deve ser implementada antes de considerar essa integração completa.
