# Drenagem do host antes do fechamento privado ativo — 7.3–7.5/8.2 parciais

## Posse, cleanup e ordem

A lease do chat é vinculada à identidade nativa original de perfil/partição/janela antes dos hooks de startup e da preparação de inputs privados. Contexto ausente não autoriza trabalho com inputs sem escopo. A associação serve para cleanup; não concede permissão de ação.

`AgentShutdownBarrier.runAfterScopeDrain` cancela somente entradas compatíveis e espera seu `finally`/lease antes de chamar teardown. Snapshot do proprietário é imutável, nova admissão no escopo fica bloqueada durante cleanup, filtros sobrepostos são recusados e o mapa tem limite32. Um filtro de perfil abrange suas partições; um filtro de janela não cancela outra janela da mesma partição. Proteção terminal conserva somente o prazo já concedido, sem extensão durante drain. Timeout/erro veta teardown e permite retry após cleanup real. Shutdown global aguarda operações de cleanup por escopo já admitidas antes de parar sidecar/journal; entrada de scoped drain durante shutdown global é recusada, sem simular ACK.

No main, fechamento **manual** privado drena a janela antes de fechar suas abas: o guard de busy continua sendo aplicado, agora após a tarefa proprietária terminar. Não há bypass global do executor. Fechamento terminal admitido pelo Rust mantém seu coordenador/permit e sua lease; não pode aguardar seu próprio término antes do efeito físico. A liberação posterior da sessão espera as leases da partição, journal terminal e ACK nativo antes de `clearStorageData`. Exclusão normal de perfil usa o filtro de perfil antes da revogação/remoção. Fechamento físico pelo agente continua false no main.

Cancelamento descarta o checkpoint volátil que retinha os mesmos PrivateInputs; progress tardio cancelado não reinstala suspensão. `clear()` ocorre antes de resolver a lease, mesmo se havia uma suspensão anterior. Sessão suspensa sem cancelamento conserva a política existente de retomada em memória.

## Cancelamento de inferência

Planejamento de ação recebe AbortSignal também quando não há imagem de recuperação. O sinal é ligado ao cancelamento do host; invalidação visual permanece restrita à variante visual; mudar somente a política de imagem não aborta um plano textual. A promessa SDK é aguardada até sua reconciliação, sem Promise.race que solte a lease antes do ACK. Timers/listeners pertencem à execução e são removidos no finally.

Avaliações/macro planos textuais externos recebem o sinal do runtime. `macro_plan` é registrado no leitor por request ID e usa o transporte cancelável existente; `providers.text-cancellation.v1` negocia essa capacidade. SDK recusa sinal sem capacidade, espera cancelamento e ignora resposta/eventos tardios. O fast path de conversa externa também usa o controller do host e não inicia fallback local após cancelamento. A operação continua fora das23 operações autoritativas de tarefa; não reconstrói estado nem zera orçamento.

## Provas e limites

Testes de barreira verificam janela/partição/perfil, gate durante teardown, deadline/retry, proteção existente e shutdown esperando cleanup/ACK. Testes do chat comprovam retirada de um valor privado real da estrutura em memória antes do callback, descarte de suspensão cancelada e ausência de retomada do checkpoint antigo. Runtime testa planejamento textual local/externo sem recovery image e retenção da promessa até cleanup SDK; SDK/Rust testam capacidade, request ID, frame tardio e cancelamento antes de HTTP.

`verify_text_assessment_cancel.cjs` usa SDK/Rust/HTTP reais, servidor retendo a resposta, cancelamento com ACK, stream encerrado e outra tarefa preservada. É fixture de transporte, sem saída/inferência real de modelo.

`smoke_active_private_chat_main.cjs` exercita main/preload/React/chat IPC/runtime/Rust reais do checkout macOS, com provider HTTP local bloqueado. A variante browser-task prepara uma atribuição privada, admite tarefa/captura automáticas, chega a planejamento sem imagem e fecha manualmente a janela durante a chamada. Confere ausência do valor bruto no provider, nenhum comando/valor despachado, stream cancelado sem retry, busy false após limpeza, partição nova e nenhuma continuação terminal inventada. Verifica ausência do sentinel nos arquivos/logs e ausência de journal operacional/linhas L2 persistentes no userData isolado após shutdown. A variante conversation usa cumprimento puro e testa o fast path externo; não exercita atribuição privada nem admissão de AgentTask. Ambas confirmam fechamento manual final e sidecar encerrado. Não substituir prova universal de privacidade pela busca de um sentinel conhecido.

Continuam pendentes inferência local real/ModelChat/ShowUI em voo, timeout/falha e shutdown concorrentes em todas as fases, fechamento terminal pelo agente e diálogos OS, interleavings com outra janela ativa, recuperação admitida pelo produto/observação nova/orçamento durável de planejamento em voo, recursos/legacy, avaliações reais e distribuição. Não concluir7.3–7.5/8.2/9.3 por este cenário. Manter18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Planejamento pendente não é aplicado.
