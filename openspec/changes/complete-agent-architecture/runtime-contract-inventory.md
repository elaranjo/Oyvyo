# Inventário de contratos do runtime

Revisão de 1.2 sobre o caminho ativo. Rust mantém a autoridade de estado; Electron coleta observações, executa envelopes autorizados e solicita avaliações. Os modelos produzem propostas/evidência. O inventário descreve os contratos atuais e seus testes; critérios comportamentais permanecem nos respectivos itens da change.

| Domínio | Proprietário e representação Rust | Adaptador/consumidor TypeScript | Verificação relevante |
| --- | --- | --- | --- |
| Tarefa e escopo | AgentRuntimeState; Request/Response; TaskAcknowledgement; AgentOperation | SidecarAgentState; isTaskState; task_acknowledgement.ts | Estado e campos conhecidos, perfil/aba/ID, propriedade estabelecida em start/resume, leitura sem propriedade, resultado obsoleto, conexão substituída |
| Revisão | objective_revision; AgentObjectiveUpdated; identidade da observação | updateTaskObjective; contexto aceito da sessão | Incremento único, invalidação de observação, descarte de ACK de revisão anterior e evento incompatível |
| Expectativa | ActionExpectation; expected_outcome; parser de ação; effect_dependency | SidecarTaskDecision; PendingEffectCheck; critério recebido do Rust | Ausência/limite/tautologia lexical no parser, descarte antes de execução, ligação à ação e geração anterior; qualidade semântica integral pertence a 5.1 |
| Operação | AgentActionCommand; ActionExecutionStatus; agent_action_result v2 | SidecarAction; recordTaskActionResult; proposta preservada e cópia de despacho | Igualdade completa com a proposta, coerência de success/status, dependência de efeito, rejeição sem consumo, consumo único, grounding sem reescrever autorização |
| Efeito/impacto | EffectAssessment; EffectEvidence; EffectStatus; TaskImpact | SidecarEffectAssessment; builder e parser de avaliação | Duas observações estruturadas, fonte conhecida, hashes/gerações, assessor e incerteza, ACK e barreira de ação dependente |
| Entrega | TaskCompletionAssessment; TaskCompletionStatus | SidecarTaskCompletionAssessment; assessCompletionProposal | complete/pending/uncertain, revisão/geração/fingerprint, evidência atual, citação e resultado coerente; síntese/deduplicação integral em 5.x |
| Recuperação | RecoveryContext; ExternalRecoveryStatus; InferenceFailureCounters; InferenceFailureKind; AssistanceReason | recovery_context.ts; cache de sessão; decisões e diagnóstico tipados | Enum/versão/campos exatos, escopo, rodadas/acumulados/orçamento preservados, snapshot defensivo; execução completa da política em 6.x |
| Falha antes do despacho | RecoveryFailureReport; ReportedRecoveryFailureKind; agent_set_strategy com common-recovery.v1/v2 | setTaskStrategy com relato tipado; preflight/grounding/conclusão e objetivo sem proposta | Proposta/estágio/escopo atuais, ACK com ação ou sem ação conforme o tipo, rejeição de relato tardio/duplicado, consumo único e nenhum efeito/execução fabricado; revisão de saídas em recovery-exit-review.md |
| Próximo requisito | TaskNextRequirement; NextRequirementKind; GoalReconciliation | goal_reconciliation.ts; nextRequirement; contexto de planejamento delimitado | pending obrigatório, complete nulo, uncertain somente observação ou nulo, limites Unicode, campos extras/autoridade e revisão antiga recusados |
| Capacidades | Hello; versões de protocolo/contratos; CapabilityRegistry e provas de capacidade efetiva | handshake; guards antes de start/resume; validação de capacidades/provas | Capacidade ausente, versão desconhecida, metadados contraditórios, opt-ins opcionais, API anterior e falha fechada sem retorno ao loop removido |

## Versões e evolução

O transporte permanece protocol.v2. ACK operacional v1 usa include_task_acknowledgement. Recuperação v1 usa include_recovery_context e exige o ACK. Resultado estrito usa result_version=2; reconciliação de entrega usa reconciliation_version=1 e completion-assessment.v2. Campos opcionais não concedem capacidades: o runtime ativo exige os contratos que consome. Pedidos anteriores sem opt-in conservam o envelope anterior. Rejeições não recebem confirmação de operação bem-sucedida.

Os contratos de efeito/entrega não aceitam comandos ou permissões vindos do avaliador. Campos de página/imagem/ferramenta são evidência não confiável; o objetivo e sua revisão vêm do host. A identidade de cada retorno é conferida antes de promover contexto/eventos, e o canal é conferido novamente ao resolver a espera assíncrona.

## Fontes e prova

Definições centrais: crates/oyvyo-core/src/types.rs e crates/oyvyo-agent-sidecar/src/protocol.rs. Estado/produção de respostas: crates/oyvyo-agent-sidecar/src/main.rs. Adaptadores: src/core/rust_sidecar_client.ts e src/core/browser_task_runtime.ts. Validadores de fronteira: task_acknowledgement.ts, goal_reconciliation.ts e recovery_context.ts no mesmo diretório.

Provas do consumidor: rust_sidecar_client.test.ts, browser_task_runtime.test.ts, task_acknowledgement.test.ts, goal_reconciliation.test.ts, recovery_context.test.ts e chat_image_exposure.test.ts. Provas do produtor: testes Rust de tipos, protocolo, serviço e barreiras. O smoke Electron/CDP com release atual exercita integração e modelos locais reais; planner/avaliador externos de fixture não representam julgamento de provider real.

1.2 ainda precisa de fechamento contra os critérios transferidos de autoridade integral e evolução/compatibilidade do protocolo. A tabela não declara concluídos o fluxo real de chat com escalonamento, a qualidade integral do diagnóstico/ciclo externo, a política de assistência ou os gates de aceite. O encaminhamento das saídas foi fechado em 6.3 com a extensão v2 e a revisão de saídas. Os critérios de origem e sua classificação corrente permanecem rastreados em baseline-audit.json e traceability.md.

## Atribuição externa — incremento de 6.4

A promoção a executada/verificada/refutada exige a tentativa externa correlacionada à ação, revisão, geração/fingerprint e perfil/aba; o status agregado sozinho não serve como prova. Efeito/impacto incerto não é refutação. IDs são monotônicos por tarefa e não reiniciam com revisão de objetivo. external-recovery-attribution-contract.md descreve a matriz de atribuição e seus limites; 6.4 ainda não está concluída e não há prova de journal/restore ou provider real por essa mudança.

## Cancelamento por pedido — pré-requisito de 6.4/4.7

agent.request-cancellation.v1 negocia a interrupção independente de agent_next_action e seu AbortSignal opcional no cliente. O registro distingue flags de pedido e de tarefa; timeout dos tipos suportados solicita cancel do request ID. O transporte textual externo pode ser interrompido sem apagar a tarefa. request-cancellation-contract.md descreve escopos/testes; a corrida de proposta já preparada é tratada pelo contrato de reconciliação abaixo. Isso não declara completo o repasse de frames, cancelamento de todos os tipos de RPC ou o ciclo de vida de 4.7.

## Resposta de planejamento não entregue

`agent.undelivered-planning.v1` acrescenta a 17ª operação, `agent_reconcile_planning_request`. O recibo é volátil, vinculado ao pedido e não constitui autorização de execução. Exige testemunho do host de não entrega e não despacho; aprovações resolvidas/resultados/avaliações recusam descarte. O SDK aguarda confirmação antes de permitir outro planejamento e valida o recibo antes de eventos. Veja `undelivered-planning-contract.md`. Preserva orçamento/pausa; não é journal nem replay após crash.

## Frame atual na recuperação externa — incremento de 6.4/4.7

`agent.recovery-image.v1` negocia `recovery_image` opcional na operação existente de planejamento; continuam 17 operações. Após grounding indisponível e escalonamento nativamente justificado, um PNG atual autorizado pode chegar ao modelo de recuperação efetivo via payload nativo. Escopo/fingerprint, prova/consentimento, bytes/hash/dimensões e orçamento são conferidos antes do envio. O runtime espera a reconciliação do cancelamento; propostas entregues e invalidadas, inclusive finish não avaliado, são descartadas por sua identidade. O frame não entra no estado/ledger/memória. `recovery-image-contract.md` documenta o subconjunto comprovado e os critérios ainda abertos de 6.4/4.7.

## Texto renderizado selecionado e consulta adicional — incremento de 3.2/6.4

`agent.page-content.v1` negocia content opcional em agent_observe, sem acrescentar operação (17). Contagens UTF-16, hashes sanitizados e limitações participam da identidade da observação; o SDK/Rust validam o contrato fechado. O host seleciona 16.000 bytes após sanitização de uma leitura limitada do body e atende requisitos de observação aceitos antes de outra mutação. A assinatura de página não confunde troca de trecho com atividade humana. O prompt Rust declara cobertura e distribui seu orçamento sem JSON parcial. Veja `page-content-contract.md`; representação rica, lookup por região/tabela, objetivos longos, cobertura real e recursos continuam parciais.

## Estrutura isolada no caminho ativo — incremento de 3.1

`agent.page-structure.v1` negocia `content.structure`, com DOM/regiões/blocos/controles/layout e AX em referências somente de leitura, vinculadas ao digest da leitura e à geração da observação. O serviço confere perfil/aba e uma referência privada do documento, usa AgentWorld, limita a coleta e não guarda a captura bruta no cache compartilhado. Bookends de texto/campos e um contador de mutações cercam a coleta DOM/AX; inconsistência vira indisponibilidade, sem inventar snapshot completo. O host sanitiza antes do sidecar e bloqueia imagem para ecos protegidos redigidos. Node/Rust rejeitam autoridade, alvos executáveis e proveniência inválida; o planner e avaliadores recebem resumos limitados. `page-structure-contract.md` documenta esse incremento; a aquisição dos alvos passou a integrar a janela descrita abaixo, sem concluir a matriz integral de 3.1.

## Janela comum de aquisição — incremento de 3.1

`agent.observation-window.v2` negocia o limite atualizado de até cinco tentativas de aquisição por janela, sem nova operação. A leitura de conteúdo e estrutura cerca a coleta de alvos; documento/grafo/epoch/estado material devem concordar. O retry de observação tem prazo global de 15 segundos, limite por leitura de dois segundos e backoff com jitter; não solicita inferência nem repete ação. O esgotamento sem evidência válida suspende a tarefa; falha contínua com leitura final válida exporta zero alvos e limitação explícita. SDK/serviço correlacionam a contagem aos nós e a epoch à estrutura antes de alterar estado. O cache de percepção cerca retornos tardios e o hit-test percorre shadow/frame ancestrais. Veja `observation-window-contract.md`; matriz integral, lookup, recursos, qualidade e distribuição continuam pendentes.

## Repetição sobre evidência material — incremento de 6.1

`repetition_gate.rs` separa o histórico de repetição do ledger curto. Tipo/parâmetros/alvo semântico e estado material são comparados sem IDs efêmeros ou metadados de coleta; expectativa/requisito reformulados não liberam repetição. Guarda entradas aceitas por revisão, detecta A → B → A, encaminha rejeições à política comum e suspende antes de inferência quando cheio. Orientação sem informação nova não o apaga; recibo nativo não entregue retira somente a proposta correlacionada. A guarda antiga de ativação SPA foi retirada. Frames de recuperação só participam por digest após validação nativa; reutilizar/retirar o mesmo frame não apaga a tentativa. Estados terminais/inativos são rejeitados antes de inferência. Veja `repetition-gate-contract.md`; matriz genérica integral, novidade visual semântica e justificativas verificáveis ainda mantêm 6.1 aberta.


## Identidade exata de amostras do frame — incremento de 6.1

`visual_pixel_identity.rs` decodifica PNG estático com limites antes de inferência e normaliza as amostras RGBA16 para o histórico de repetição. Integridade do arquivo original continua usando image_sha256 no envelope existente; pixels/base64 não entram no histórico. Recodificação sem perda/metadados deixam de liberar a mesma tentativa. Corrupção de dados/checksum, animação, truncamento e dimensões excedidas são recusados. A identidade exata não prova relevância semântica ou efeito e não fecha 6.1. `visual-pixel-identity-contract.md` descreve formatos, alocações, cancelamento e prova opcional de captura Chromium.

## Avaliação correlacionada de justificativa — incremento de 6.1/6.2

`retry_justification.rs` separa proposta de avaliação textual do retry. Mesmo com estado diferente, operação já tentada exige outra chamada de raciocínio com correlação e citações verificadas. Proof tipado entra somente no ledger de proposta aceita, com hashes/identidades em vez de citações/explicação brutas. O cache de oito contextos é privado/volátil e é limpo ao revisar objetivo; ausência/corte não concede replay. Falhas e incerteza seguem recuperação comum, contando inferência sem consumir ação bloqueada. `retry-justification-contract.md` delimita orçamento de prompt, fatos conferidos e qualidade/visão ainda não comprovadas; 6.1/6.2 seguem abertas.

## Correlação de alvo persistente por documento — incremento de 6.1/3.4

agent.target-identity.v1 negocia o formato reservado de node_id com documento e nonce por Element em WeakMap, validado pelo SDK/protocolo/serviço. A percepção o cria no AgentWorld sem atributos de página; o runtime liga à janela consistente. O gate compara alias privado ou chave semântica, separando metadata atual da identidade. Alteração do mesmo elemento ou substituição equivalente não é um reset implícito; parâmetros distintos continuam separados. A ação usa somente target_id atual e as guardas anteriores de despacho. `target-identity-contract.md` registra limites de associação, legado, limpeza e provas; critérios amplos permanecem abertos.

## Revisão visual de repetição

`agent.recovery-image-pair.v1` adiciona um anterior opcional ao envelope v1, com testemunha privada nativa, limite combinado e cache volátil. Justificativa visual v2 é uma avaliação separada do planner e mantém regiões apenas como evidência. Consulte `visual-retry-review-contract.md` e `repetition-gate-closure-review.md`. Isso completa 6.1; 1.2 continua aberta para todos os contratos restantes.

## Ledger e diagnóstico

A tarefa 6.2 foi concluída conforme `recovery-diagnosis-closure-review.md`: evidência correlacionada por tentativa, projeção de expectativa/observação anterior e diagnóstico, histórico de sinais/rejeições entre chamadas e base nativa para alternativas. Esses registros são internos e voláteis; não acrescentam autorização ou prometem checkpoint durável. Compatibilidade de registros anteriores usa o campo evidence opcional; qualidade semântica permanece em 9.x.

`agent.recovery-evidence.v1` negocia motivos tipados para imagem de recuperação além de grounding. Estado/avaliação registrados pelo Rust sustentam o motivo; o contrato de efeito/conclusão no wire não recebeu um campo de autorização visual. Consulte `recovery-evidence-contract.md`.

`agent.recovery-counters.v1` negocia failure_breakdown no contexto de recuperação: schema fechado, ACK/escopo/rodada correlacionados, somas e monotonicidade conferidas. Clientes anteriores não recebem a extensão. Consulte `recovery-counters-contract.md`; os números são metadados somente de leitura.

## Teto acumulado de planejamento

`agent.planning-budget.v1` anuncia `global_planning_budget` em estados/eventos de suspensão. `global-planning-budget-contract.md` define reserva antes de planejamento/reviewer, uso/teto nativos preservados entre rodadas, extensão somente por retomada explícita e limites da métrica. O SDK recusa esse motivo sem capacidade; journal/restore continuam pendentes e devem incluir ambos os campos.

## Proposta e revisão de assistência

`agent.assistance-review.v1` habilita `request_help` somente no schema interno de planejamento. O reviewer independente e correlacionado produz human_only/investigate/uncertain; o Rust valida testemunho/mensagem ou ação de risco limitado antes dos gates normais. Não há comando público request_help, mudança de formato do evento de ajuda ou autorização pelo modelo. `assistance-review-contract.md` registra as negativas e a saída genérica de esgotamento ainda pendente de 6.5.

## Política central final de assistência

`agent.assistance-policy.v1` é obrigatório no runBrowserTask antes de iniciar. A revisão independente cobre proposta explícita e saída por reparos; recovery_exhausted exige refutação nativa real. Somente wait_for_agent_help emite ajuda com escopo/fase/mensagem revisados; uncertain/unavailable suspende resource_unavailable. `assistance-policy-contract.md` registra a evolução interna do schema e o fechamento de 6.5 sem alterar o formato público de help/suspended.

## Família de resposta por operação e ação antes da promoção

O incremento `response-correlation-contract.md` faz as 17 operações recusarem resposta conhecida de outra família antes de ACK/recuperação/eventos. Validação compartilhada de ação e números/expectativa ocorre na mesma fronteira. Um teste de paridade compara nomes/cobertura com os enums Rust, sem tratar comparação de fonte como prova integral de semântica. A aceitação de conteúdo/correlação de efeito/entrega antes da promoção ainda precisa da revisão de 1.2.

### Aceitação antecipada de efeito/conclusão

`PendingRequest.assessmentExpectation` retém apenas correlação/decisão esperadas do payload enviado. `validateAssessmentReply` é compartilhada pelo recebimento e métodos públicos e roda antes de promover ACK/recuperação/eventos. Veja `assessment-reply-acceptance-contract.md`; 26 adulterações após ACK válido e mutação da guarda antecipada comprovam a fronteira. Outros domínios da 1.2 ainda estão abertos.

### Semântica antecipada dos demais recibos de tarefa

`validateTaskReplySemantics` cobre fase/decisão de start/objetivo/pausa/ajuda/suspensão/retomada/permissão/descarte/resultado/cancelamento e recibo de observação, antes de ACK/recuperação/eventos. `permissionApproved` e `observationExpectation` guardam somente booleano/geração/quantidade, sem conteúdo. Famílias que definem estado exigem sua presença. `operation-reply-acceptance-contract.md` registra 28 corrupções, retirada detectada da guarda e quatro controles positivos. Negociação/capacidades e revisão integral de round-trip continuam em 1.2.

### Hello/capacidade efetiva e snapshots defensivos

`isHelloPayload` e `validateCapabilityReply` são compartilhados entre recepção e API, antes de eventos/cache. `PendingRequest.capabilityExpectation` contém somente identidade de provider/modelo/perfil/revisão/fingerprint; sem endpoint bruto. Campos fechados, papéis únicos, tempo não negativo e cópias defensivas acompanham a correlação existente. `capability-reply-acceptance-contract.md` descreve 17 recusas, mutação detectada, callbacks de hello e isolamento do cache. A revisão de fechamento nativa/bidirecional de 1.2 continua pendente.

## Revisão conjunta de fechamento

`contracts-closure-review.md` supera as pendências históricas de 1.2 descritas acima. As 17 operações agora possuem troca nativa positiva pelo SDK, além das provas de rejeição/obsolescência/compatibilidade dos incrementos. A tarefa 1.2 está concluída; qualidade semântica, fluxo chat/UI, journal e distribuição continuam em seus critérios próprios. Progresso 17/55; origens 10/40/13.

## Capacidade de entradas privadas — incremento de 2.6

`agent.private-input.v1` acrescenta semântica de valor opaco às ações type/select existentes, mantendo protocol.v2 e17 operações. Rust impõe Sensitive/Ask e o host resolve o valor só para o executor após conferência de escopo/origem/destino e aprovação atual. O recibo conserva a proposta opaca. `private-input-contract.md` delimita reconhecimento, ciclo de vida, bloqueio conservador de imagens por view e provas sintéticas/nativas; não fecha2.6.

## Proteção de redação por view — incremento de 2.6

Sem nova capacidade/operação, a proteção host de `private-surface-contract.md` substitui o booleano de exposição por estado privado limitado ao objeto físico. O estado de redação sobrevive ao fim da tarefa, não transfere referência executável e é apagado na destruição; associação perfil/aba é imutável. O smoke estendido prova outra tarefa de leitura sobre campo/eco ainda contendo o marcador, sem enviá-lo ao planner. O handler é testado separadamente com serviços simulados.

## Contexto protegido de envio — incremento de 2.6

`agent.protected-data.v1` acrescenta protected_data opcional booleano a agent_observe (protocol.v2,17 operações). O host calcula antes do recorte; SDK negocia/valida antes do transporte. Rust conserva a flag na observação/fingerprint e eleva também campos/nós redigidos, sem false rebaixar essa evidência. Autoridade de envio e investigação usam a mesma política. `protected-form-transfer-contract.md` descreve compatibilidade, consentimento, efeito real por Enter e limites.

## Consentimento de URL redigida — incremento de 2.6

`agent.redacted-destination.v1` anuncia a regra nativa sobre marcador literal/percent-encoded em destino efetivo. Nenhum campo/operação nova: protocol.v2 e17 operações preservados. Runtime exige a capacidade antes de aceitar um clique/form_action redigido; destino/ação/geração continuam correlacionados. `redacted-destination-contract.md` distingue clique em alvo atual de navegação com placeholder e registra a prova com receiver real.

## Propostas de ferramentas nativas — etapa histórica de schemas

`browser_tools.rs` e `browser_task_contracts.ts` validam comandos/escopo/allowlist e pisos de risco. Não há nova operação ou capacidade IPC nesta etapa: as17 operações daquela etapa continuam iguais. PageToolsDispatcher oferece descoberta somente de leitura com executionReady:false e perfil/janela reais. `native-tool-contracts.md` registra o que falta para negociação, admissão na tarefa Rust e despacho autorizado.

## Revisão de ferramentas vinculada ao Rust — 18 operações

`agent.native-tool-contract.v1` acrescenta agent_review_browser_tool com ACK e window_id opcional imutável em agent_start. Chat/runtime encaminham a janela negociada; Rust confere seu estado/observação e SDK valida escopo/digest/piso/false antes de promover contexto/eventos. A operação é consulta sem lease e não altera fase/ações/orçamento. As 18 operações foram repetidas pelo SDK compilado; Electron/registro reais comprovam revisão sem mutação de 12 ferramentas disponíveis e recusas. `native-tool-review-contract.md` delimita prova e autoridade restante de8.1/8.2. Relatórios anteriores de17 operações permanecem históricos, sem reatribuição.

## Proposta nativa autorizável na fila única — 8.1 concluída

agent.native-tool-actions.v1 negocia native_tools opcional em agent_next_action, sem aumentar18 operações/protocol.v2. native_tool transporta comando fechado em value, sem target/coordenadas; usa action ID/pending_action/consentimento/expectativa/recibo existentes. Rust vincula o contexto ao estado vivo e não admite ferramenta/aba fora da allowlist; SDK valida antes de ACK. Histórico nativo só aceita payload redigido, nunca como comando executável. `native-tool-actions-contract.md` e a revisão de fechamento distinguem o contrato comprovado de8.1 da integração de serviços/efeitos ainda pendente em8.2. Progresso18/55; origens10/40/13.

## Admissão de despacho e serviço compartilhado — 8.2 parcial

`native-tool-dispatch-contract.md` acrescenta agent.native-tool-dispatch.v1/agent_begin_native_tool,19ª operação com ACK. A admissão consome uma flag da ação autorizada existente, vinculada a escopo/geração/ação/digest atuais; recibo v2 depende dela. SDK confere a resposta antes de ACK/eventos e cancela request em abort/timeout. O protocolo aceita somente os matchers nativos fechados allow/deny, preservando a recusa de Ask arbitrário de entrada.

O executor host resolve registros reais, copia contexto/ação, confere atualidade antes/depois do ACK e chama o corpo compartilhado dos serviços de busca/zoom. O bloqueio manual permanece. Busca seguinte não herda query de outra tarefa ou sessão manual diferente; IDs0 são válidos. Operações find reportam dispatched, sem confirmação de efeito por despacho; zoom tem readback do fator. Erro de stop conserva incerteza e não reflete mensagem privada. Prova Electron/Rust/SDK real cobre6 serviços, duplicata concorrente com somente um efeito e cancelamento/janela/observação inválidos sem novos efeitos. Planner/mapa de abas e avaliação uncertain são fixtures.

18/55 tarefas e10/40/13 origens preservados;8.2 e2.6 continuam abertas. Próximo trabalho: observação/resultado nativo correlacionado e avaliação independente, ligação ao chat/runtime/UI, e integração de abas/transição de escopo, arquivo/PDF/clipboard/share e destinos/entregas. Não expor contexto de ferramenta ao chat antes de o runtime conseguir consumi-la e verificar a entrega; não substituir isso por citação sintética de página. As provas/contagens de18 operações anteriores são históricas.

## Criação explícita na transição existente —20 operações

`agent.native-tab-creation.v1` e `native-tab-creation-authority-contract.md` acrescentam o estado fechado tab_creation, com inventário anterior/posterior completo e exatamente um ID novo ativo. A operação agent_transition_tab existente só aceita esse testemunho para a ação tab_create autorizada/admitida e com recibo operacional, preservando tarefa/orçamento e exigindo nova observação/avaliação. SDK valida capacidade/comando/ACK antes de promover escopo; dados de inventário completos não entram no resumo limitado do planner. O round-trip cobre ativação e criação com recibos sintéticos, não criação física de navegador. Serviço físico, privacidade e ligação chat/CDP/readback para criação ainda pertencem a8.2; descoberta continua sem tab_create. Relatórios anteriores mantêm o número e o escopo próprios da ocasião.

## Serviço físico de criação pelo chat —20 operações preservadas

`native-tab-creation-chat-contract.md` liga o contrato de criação ao serviço compartilhado real: nova view em branco, preparação privada limitada/cancelável, URL autorizada e ativação depois de revalidar origem, inventário e identidade física do destino. Dispatcher/runtime negociam criação separadamente, coletam inventário real, transferem a mesma tarefa e exigem nova observação/readback antes de efeito/entrega. Dez variantes Electron/CDP/Rust usam modelos/consentimento de fixture; nenhuma prova de UI renderizada, self-close ou entregas OS é atribuída ao incremento. O texto anterior sobre ausência da ligação física é histórico da etapa de autoridade sintética.

## Self-close preparado sem consumir resultado —20 operações

`native-tab-self-close-authority-contract.md` e agent.native-tab-self-close.v1 estendem agent_transition_tab para tab_close da própria aba já autorizado/admitido em Executing. O estado tab_close_handover exige origem ainda presente e sobrevivente ativa distinta; move o vínculo mantendo ação pendente, ledger e budget, sem resultado ou confirmação. O estado tab_self_close é a observação posterior e permite origem presente/ausente; somente ausência com sobrevivente vinculada ativa pode sustentar confirmação. SDK/protocolo/serviço diferenciam as famílias e conservam ACK/escopo correlacionados. Round-trip é sintético; host físico, callbacks/privacidade/CDP/readback, última aba e demais critérios de8.2 permanecem pendentes.

## Self-close físico com sobrevivente —20 operações preservadas

`native-tab-self-close-chat-contract.md` liga a ação única ao serviço compartilhado com sobrevivente definida antes do consentimento, preparação privada, ativação e transferência/callbacks/CDP antes de destruir a origem. Readback na sobrevivente confere view original e inventário atual. Orientação durante handover impede fechar e é reconciliada na mesma tarefa, sem perda da mensagem. Nove variantes Electron/CDP/Rust usam modelos/consentimento de fixture; última aba e escolha OS real de beforeunload continuam pendentes. O registro anterior sobre ausência da ligação física descreve a etapa sintética do contrato.

## Última aba com substituta — 8.2 parcial

`native-last-tab-replacement-contract.md` integra a política fixa new-tab à mesma ação tab_close, sem operação adicional de protocolo. Descoberta opt-in guarda preferência/revisão e origem física; criação em branco, carga inicial limitada, preparação privada e navegação interna precedem o handover Rust/SDK/chat/CDP. Somente o readback posterior da origem/inventário pode sustentar confirmação. Oito variantes físicas de fixture cobrem aprovação, negativa, preparação/cancelamento, política alterada e falha após transferência; efeito parcial não habilita replay. Close-window com resultado terminal/shutdown, beforeunload OS real, observação/recuperação geral e entregas OS permanecem obrigatórios. Não comprova NewTabData IPC, UI renderizada, modelos reais, journal ou distribuição;18/55 e aceite not-attested preservados.

## Drenagem de tarefas antes do shutdown — 8.2/7.1/4.7 parciais

`agent-shutdown-drain-contract.md` liga a entrada real do chat a uma barreira anterior ao unload dos modelos e ao stop do sidecar em shutdown(). Registro precede hooks de startup e o finally libera o lease inclusive em falha de startup/cleanup. Drenagem solicita cancelamento, recusa novas mensagens/orientação durante toda desmontagem e aguarda a limpeza; timeout de5s recusa teardown e permite tratamento/retry pelo coordenador existente. Nenhum dado da tarefa é retido pela barreira.

Testes cobrem ordem, prazo, retry, callback de cancelamento falho, erro de teardown e entrada real do chat pendente/startup falho. O smoke Electron/Rust acrescenta uma nona variante de última aba: shutdown durante preparação cancela e mantém origem/substituta sem navegação, transferência ou falso sucesso; callback de teardown só ocorre após busy=false. O callback é controlado: não atesta app.quit nem shutdown completo do app instalado. Modelos/consentimento continuam fixtures.

A base atual cancela tarefas comuns; ainda não protege uma reconciliação terminal de close-window. Retomar8.2 por observação nativa sem documento inventado, resultado terminal Rust correlacionado, proteção limitada antes de encerrar o sidecar e recibo sanitizado aplicável ao perfil. Não liberar close-window ao planejamento por esta base. Journal/retomada7.3–7.5, beforeunload OS real, UI/modelos reais e distribuição permanecem com critérios próprios. Sem promoção:18/55,37 abertas,10/40/13 e aceite not-attested. Relatório próprio: docs/evidence/complete-agent-architecture/agent-shutdown-drain/validation.json; auditoria162 fontes/76 estágios após prova, com snapshot anterior preservado contra native-last-tab-replacement/validation.json.

## Evidência terminal de janela sem página posterior — 8.2 parcial

`terminal-window-evidence-contract.md` separa preparação e observação física de close-window da observação de página existente. Rust/TS conferem envelope fechado, identidades e vetores canônicos; só janela/view originais destruídas, inventário vazio e nenhuma aba ativa sustentam confirmação física. Preparação, registro removido, aba destruída sozinha ou substituta não bastam. A canonicalização ordena recursivamente as chaves, inclusive quando outra crate habilita preserve_order de serde_json. Os parsers de página não aceitam esse pacote terminal.

`captureTerminalWindowClose` no módulo de abas de produção conserva referências originais, escopo e recibo correlacionado, sem executar fechamento ou conceder dispensa de shutdown. Navegação, recriação/política/perfil divergente observados e descarte invalidam o testemunho. A preparação entregue é cópia. O coletor não é lease atômico de todo o período entre leituras: a integração deve cercar suas mutações e não atribuir efeito concorrente ao agente por mera ausência física.

Seis variantes Electron com criação/fechamento reais comprovam fechamento e invalidadores; destruir outra janela ou somente a view não confirma a original. Recibos/pedidos de fechamento são fixtures do host. O harness mantém seu processo vivo entre donos para só aprovar após emitir o relatório completo. Não há comando terminal pelo chat, resultado de tarefa no sidecar, app.quit, beforeunload OS real, persistência ou UI/modelo real atestados.

Validação:1.984 testes TypeScript/164 arquivos,284 Rust/1 opt-in ignorado, typecheck, lint (zero erros/15 avisos preexistentes), build completo, round-trip20 operações e regressões de última aba/self-close. Snapshot anterior foi preservado e confere com agent-shutdown-drain/validation.json; auditoria167 fontes/79 estágios. Relatório próprio: docs/evidence/complete-agent-architecture/terminal-window-evidence/validation.json. Sem promoção:18/55,37 abertas,10/40/13 e aceite not-attested.

Retomar pela operação/capacidade Rust/SDK terminal e validação de reply antes de ACK, serviço físico admitido/coordenadores normal e privado, proteção limitada antes de shutdown, efeito/entrega sem página inventada e recibo sanitizado aplicável ao perfil. Journal/retomada7.3–7.5 e demais37 tarefas mantêm critérios completos. Não repetir a construção inicial do coletor como ausente, nem usar o classificador puro como aceitação de tarefa.

## Registro terminal Rust/SDK e reserva da ação — 8.2 parcial

`terminal-window-authority-contract.md` acrescenta agent_record_window_close e a capacidade agent.terminal-window-close.v1:21 operações reconhecidas. Preparação exige a ação própria tab_close em Executing, autorização/admissão e escopo/expectativa/observação atuais. Registro posterior distingue fechado/não fechado e aceita apenas retry exato; não reabre preparação depois do resultado nem aceita alteração de fatos/contexto/ação/digest. Cancelamento explícito continua permitido. SDK confere campos/família/correlação/hash/stage/closed/Executing antes de ACK/cache/recovery/eventos e novamente na API pública.

A transação reserva o pending action e bloqueia operações comuns de página/estratégia/revisão/planejamento/intervenção/retomada/aprovação/descarte/resultado genérico. Não consome ação, orçamento ou ledger, não cria uma observação posterior de página e não conclui o objetivo. A expectativa/observação anteriores ficam como correlação histórica; consulta de estado não as torna atuais. A reserva no Rust não dispensa cancelamento/drenagem do host.

O round-trip SDK/sidecar comprova21 operações, dois resultados terminais sintéticos, retries e bloqueio das rotas comuns, sem browser executor. O novo smoke Electron combina admissão/tarefa Rust reais e coletor físico de produção: uma janela/view destruídas e outra mantida viva produzem fatos corretos no sidecar, sem página posterior. Planejador, aprovação e pedidos físicos de fechamento são fixtures; não passa pelo chat/executor nem faz app.quit, reconciliação de efeito/entrega ou persistência terminal.

Passaram2.010 testes TypeScript/164 arquivos,286 Rust/1 opt-in ignorado,574 testes SDK/ACK/paridade direcionados incluídos na suíte, typecheck, lint (zero erros/15 avisos preexistentes), build completo e regressões de última aba/self-close. Snapshot anterior preservado e conferido contra terminal-window-evidence/validation.json; auditoria168 fontes/82 estágios. Matriz124/63, OpenSpec estrito e diff-check preservados. Relatório próprio: docs/evidence/complete-agent-architecture/terminal-window-authority/validation.json.

Mantidos18/55,37 abertas,10/40/13 e aceite not-attested. Próxima integração: consumir o resultado operacional uma vez, avaliar efeito e reconciliar a entrega por fatos nativos, ligar executor/chat/coordenadores normal e privado e proteger por prazo a reconciliação antes do shutdown; provar cancelamento/quit, beforeunload OS e persistência sanitizada. Journal/retomada7.3–7.5 e demais critérios completos continuam obrigatórios. Não repetir o registro inicial de evidência no Rust como ausente nem chamar o estado Executing de tarefa concluída.

## Consumo, efeito e entrega terminais — 8.2 parcial

`terminal-window-assessment-contract.md` acrescenta agent_assess_window_close e a capacidade agent.terminal-window-assessment.v1:22 operações. O efeito valida o testemunho registrado, consome pending action/autorização/admissão uma vez, registra operação succeeded/unknown e efeito/impacto separados, sem novo frame/DOM/URL. Ledger e orçamento permanecem; histórico recebe ação/proveniência sanitizados. Alvos/conteúdo anteriores são aposentados, preservando somente correlação histórica do ACK. Presença de campos nullable é exigida nos parsers, sem converter ausência em null silencioso.

Entrega é avaliação distinta do objetivo original: complete exige fechamento/efeito confirmados e seu próprio veredicto; pending exige próxima entrega limitada; uncertain não admite comando como investigação. Invalidação runtime só declara uncertain. Pending/uncertain suspendem com native_scope_reconciliation, sem ajuda automática ou replay. A interação/continuação do escopo suspenso ainda precisa da integração de produção e evidência nova; o motivo não autoriza a página anterior a voltar a ser atual. Impacto não substitui a avaliação independente do objetivo.

SDK valida hashes/correlação/campos/decisão/fase antes de ACK/cache/recovery/eventos e novamente na API pública. Seu marcador limitado de fases rejeita ACK de registro/efeito atrasado depois da entrega; dois testes mantêm respostas em voo e verificam que a fase final não regride. Não há texto da próxima entrega na expectativa de reply. O caminho não grava checkpoint nem experiências; campos de próxima entrega retidos na transação são limitados e em memória, sem eco no recibo/recovery genérico.

Passaram2.076 testes TypeScript/165 arquivos,289 Rust/1 opt-in ignorado,640 testes SDK/ACK/paridade/contrato direcionados incluídos na suíte, typecheck, lint (zero erros/15 avisos preexistentes), build completo e round-trip22 operações. O smoke Electron/Rust registra quatro resultados: complete, pending com síntese originalmente pedida ausente, uncertain com janela viva e uncertain apesar da destruição. Só o primeiro conclui; três suspendem, sem página posterior. Planejador, aprovação, pedido físico e avaliadores são fixtures; não há qualidade real ou roteamento de avaliação de produção atestados. Regredidos última aba, self-close com sobrevivente e coletor físico.

Snapshot anterior preservado e conferido contra terminal-window-authority/validation.json. Auditoria172 fontes/85 estágios, matriz124/63, OpenSpec estrito e diff-check passam. Relatório próprio: docs/evidence/complete-agent-architecture/terminal-window-assessment/validation.json. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested.

Retomar pelo roteamento de avaliações no executor/chat com objetivo/evidência/entregas correntes, proteção limitada da reconciliação antes de drenagem/shutdown, coordenadores normal/privado, renderer ausente, quit/cancelamento, beforeunload OS real e recibo terminal sanitizado aplicável. Completar continuação de trabalho pendente sem usar fechamento como prova de resposta/arquivo ausente. Journal/retomada7.3–7.5, UI, modelos reais e distribuição conservam critérios completos. Nenhuma tarefa ou origem é promovida por este incremento.

## Proteção terminal limitada e posse da limpeza — 8.2 parcial

`terminal-shutdown-protection-contract.md` descreve a lease interna de prazo máximo30s, sem concessão/renovação durante drenagem. Expiração, cancelamento e liberação interrompem só sua tarefa; teardown continua condicionado à limpeza. O chat retém busy/posse até desconectar e vincula cancelamento ao token capturado. Handles aposentados não interferem na tarefa seguinte.

O smoke próprio comprova evento Electron window-all-closed real, cancelamento de uma tarefa comum Rust e parada real do sidecar somente após efeito/entrega aceitos e limpeza da tarefa protegida. Planejador, aprovação, fechamento físico e veredictos são fixtures. Não exercita o executor/chat terminal, coordenadores da aplicação, app.shutdown, persistência, OS/UI ou modelo real. Regressões cobrem quatro avaliações terminais, nove substituições da última aba, nove self-close e entradas privadas. O audit anterior foi preservado byte a byte e conferido contra terminal-window-assessment/validation.json; o audit renovado contém173 fontes/87 estágios, sem promoção de tarefa/origem.

Relatório deste candidato: docs/evidence/complete-agent-architecture/terminal-shutdown-protection/validation.json. A integração restante exige executor/chat e coordenadores normal/privado, selagem privada/renderer ausente, avaliações independentes, cancelamento/quit, recibo sanitizado normal/privado em memória e continuação com nova evidência sem replay. A lease isolada não concede autorização de fechamento. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested; journal7.3–7.5, qualidade e distribuição conservam critérios integrais.

## Coordenadores e serviço físico terminal — 8.2 parcial

`terminal-window-coordinators-contract.md` acrescenta o serviço físico da janela da única aba e a capacidade interna consumida pelos coordenadores normal/privado. O main instala ambos sem isenção global de busy. Antes do pedido físico, o serviço exige ACK Rust de preparação correlacionado; revalida perfil/partição/inventário/política/identidade, limita callbacks e conserva incerteza sem replay. O normal mantém o snapshot anterior e a guarda após persistência; o privado mantém a decisão de downloads e só aplica transient host após o commit válido. Revogação durante uma espera impede fechamento atrasado mesmo após remover o registro da capacidade.

A prova própria contém12 variantes Electron/Rust/SDK reais, incluindo duas aprovações, cancelamentos, ACK adulterado, navegação/política/inventário, erro/espera de persistência e escolha de downloads. A regressão manual fecha duas abas, incluindo uma fixada, preservando o snapshot. Planejador, aprovação, avaliadores, persistência e downloads são fixtures; não comprova executor/chat terminal, app.shutdown, selagem privada, recibo durável, OS/UI ou qualidade de modelos. Os56 testes focados também comprovam que revogar a tarefa durante a escolha privada não deixa a janela sobrevivente em transient mode e permite nova tentativa manual.

Audit anterior preservado byte a byte e conferido com terminal-shutdown-protection/validation.json. Auditoria atual177 fontes/91 estágios; relatório próprio docs/evidence/complete-agent-architecture/terminal-window-coordinators/validation.json. Nenhuma tarefa/origem promovida:18/55,37 abertas,10/40/13 e aceite not-attested.

Retomar pela rota executor/chat usando os serviços já comprovados: preparar/selar privacidade e emissores antes da destruição, conferir ACK e conceder a proteção limitada, avaliações independentes do objetivo atual, quit/cancelamento, recibo sanitizado normal/privado em memória e continuação com contexto novo. Close-window permanece fora da descoberta até comprovar essas integrações. Não repetir o serviço físico ou a instalação dos coordenadores como se estivessem ausentes. Journal7.3–7.5 e demais critérios mantêm o escopo integral.

## Selagem privada e hook terminal no chat — 8.2/2.6 parciais

`terminal-chat-seal-contract.md` acrescenta selagem irreversível por tarefa/perfil/aba/view. Retira referências executáveis e a assinatura de destruição desta tarefa, conservando somente redação limitada em memória até a limpeza. Referências aposentadas também são redigidas; sibling owners continuam revogados normalmente. Bind/prepare/observação de página não reabrem o store. Não é detecção universal de segredos nem journal.

O hook onTerminalWindowPrepared do chat confere preparação Rust e contexto físico, recusa cancelamento/orientação ainda não incorporada, concede proteção30s sem renovação e sela antes da destruição. Aposenta conteúdo/progresso/logs genéricos e retira checkpoint pertencente ao store. Cleanup pode enviar apenas idle ao renderer original ainda no mesmo perfil/partição. Callbacks depois da limpeza não escrevem nem criam checkpoints; não há referência privada reativada.

O smoke entra no chat e chama o hook por driver de runtime controlado. Três casos usam Electron/Rust/SDK/coordenadores reais: janela normal fechada, privada fechada e falha de persistência com janela preservada/entrega suspensa. Planejador, aprovação, avaliações, manager e persistência são fixtures. Confere redação após fonte destruída, descarte final do store, proteção aposentada, checkpoint injetado e callbacks tardios. Não comprova roteamento terminal do runtime/executor, app.shutdown, recibo durável, UI renderizada, OS ou modelos reais. Os60 testes focados passaram; não promover tarefa/origem por esta prova.

Relatório próprio: docs/evidence/complete-agent-architecture/terminal-chat-seal/validation.json. Preservado o audit exato de terminal-window-coordinators/validation.json antes da renovação. A próxima implementação deve invocar o hook na rota real após ACK aceito, conectar seu sinal ao despacho/avaliações e fornecer saída terminal segura, recibo sanitizado e continuação com contexto novo. Close-window continua fora da descoberta. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested; todos os gates de journal, avaliação real e distribuição conservam seus critérios.

## Rota terminal opt-in no runtime — 8.2/5 parciais

`terminal-window-runtime-contract.md` liga descoberta condicionada, despacho admitido, ACK/preparação/selagem, sinal de proteção, serviço físico e avaliações ao runBrowserTask. O caminho retorna antes de qualquer after-page ou transferência fictícia para sobrevivente. Efeito e objetivo têm pedidos/schema JSON separados e recibos Rust correlacionados; JSON inválido, cancelamento, contexto obsoleto e truncamento do objetivo não promovem conclusão. A etapa de fechamento acompanha o efeito, independentemente de uma entrega adicional ainda pendente.

O host deve oferecer finalizador explícito de metadados antes que a descoberta permita close-window. O main ainda não o instala: descoberta padrão continua bloqueada. Um callback sem prova de durabilidade/teardown/entrega não fecha essa integração. O core pode já ter aceitado um objetivo quando a escrita final falha; a política de persistência e veto/retry de teardown ainda precisa ser implementada e comprovada, junto ao journal7.3–7.5.

A prova entra pelo chat e delega ao runtime real, com BrowserManager/CDP, observação/percepção, SDK/Rust e coordenadores reais. Injeta apenas finalizador em memória e modelos/aprovação de fixture. Oito variantes: normal, privado e fallback externo completam; síntese não entregue fica pending; JSON inválido e incerteza suspendem; recusa não fecha; cancelamento não promove avaliação tardia. Nenhum TASK_OBSERVATION/agent_observe ocorre após destruir a aba. A regressão do plano distingue fechamento confirmado de entrega pendente; o contador não confunde limpeza visual com observação de documento. Mutação manual/permit forjado continuam recusados.32 testes focados (10 novos de reconciliação) passaram.

Relatório próprio: docs/evidence/complete-agent-architecture/terminal-window-runtime/validation.json. Audit anterior preservado e conferido contra terminal-chat-seal/validation.json. A prova não atesta modelos reais, finalizador persistente, app.shutdown, entrega terminal visível, continuação, UI renderizada ou pacote instalado. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested. Retomar pelo finalizador real normal/privado, recuperação/teardown em falha, saída segura e continuação com contexto novo; não repetir a ligação inicial do runtime ou chamar a fixture de provider real.


## Recibo terminal mínimo — persistência parcial de 7.3–7.5/8.2

`terminal-task-journal-contract.md` delimita o journal de metadados: preparação confirmada antes do pedido físico, resultado correlacionado, transação/backup e retenção sem descartar objetivos pendentes. O hook aguarda a preparação e revalida posse/contexto; registro privado permanece somente em memória e a limpeza remove apenas a transação dona, inclusive se prepare terminar depois do cancelamento. A prova usa journal/chat/runtime/CDP/Rust/coordenadores reais, com planejamento, avaliações, consentimento e montagem do finalizador controlados. Leitura por outro processo comprova os bytes em disco; não comprova bootstrap/restauração de AgentTask.

Falha de preparação impede fechamento. Falha final conserva prepared e não retorna integração bem-sucedida, mesmo se o core já marcou Completed; a retentativa comprovada é somente da gravação, sem nova ação de browser. Os relatórios deste incremento ficam em `docs/evidence/complete-agent-architecture/terminal-task-journal/`. Relatórios anteriores permanecem históricos.

O backend ainda é síncrono e não está instalado pelo main. Próximo trabalho: I/O fora do thread principal com lifecycle de perfil/exclusão/cancelamento, finalizador real, veto/retry de teardown, saída segura e continuação com contexto novo. Journal operacional completo, migração/retomada explícita após crash, isolamento privado integral, app.shutdown/quit/OS, UI, modelos reais e distribuição permanecem obrigatórios. Nenhum checkbox/origem promovido:18/55,37 abertas,10/40/13 e aceite not-attested. Esta nota registra execução e não aplica o diff de revisão de planejamento ainda pendente.


## Writer terminal assíncrono — integração de lifecycle ainda necessária

`terminal-journal-worker-contract.md` registra o serviço que executa a transação normal no Worker Node, com projeção de metadados antes do transporte, fila limitada e revogação/drenagem antes da exclusão de recibos. Privado não cria worker nem arquivo; limpeza permanece possível após falha do writer normal. Queda depois do commit e antes do ACK deixa resultado desconhecido sem replay. Close recusa novos pedidos e não permite exclusão tardia publicar trabalho após a drenagem.

A prova de componente usa11 testes do serviço e smoke no Electron com entrada compilada padrão. O chat/runtime terminal tem regressão própria com journal real e montagem controlada, não instalação do worker no main. Relatórios ficam em `docs/evidence/complete-agent-architecture/terminal-journal-worker/`. O backend continua síncrono internamente, agora com serviço para isolá-lo do main; ausência de instalação/lifecycle mantém a descoberta padrão bloqueada. Retomar pela instância compartilhada, exclusão real de perfil, encerramento privado/shutdown, finalizador/delivery/teardown/continuação e journal operacional completo. Mantidos18/55 e37 abertas; nenhuma origem promovida.


## Journal compartilhado instalado no lifecycle — 7.3–7.5/8.2 parciais

`terminal-journal-lifecycle-contract.md` registra a instância normal compartilhada do bootstrap, passada ao chat e aos hooks reais de exclusão de perfil, encerramento privado e shutdown. A exclusão aguarda writer e revalida estado/janelas antes de remover diretório. A limpeza privada aguarda a tarefa retirar o último recibo, preserva memória para finalização e mantém a partição bloqueada em falha, com retry explícito deduplicado. O gate do journal antecede teardown de modelos/stores/sidecar, veta timeout sem alegar cancelamento e libera quiescência se a callback falhar. Close fica no fim dos recursos.

A prova em `docs/evidence/complete-agent-architecture/terminal-journal-lifecycle/` usa Worker/Electron, serviços reais de perfis e partição Chromium, com recibos/declaração de abas fechadas/callback de teardown controlados. Não executa main.bootstrap ou shutdown real do aplicativo; os modelos não são avaliados. Notas anteriores de serviço não instalado são históricas. O main ainda não tem finalizador terminal e a descoberta permanece bloqueada. Retomar pela finalização/entrega/falha de escrita/continuação e prova de lifecycle completa, mantendo journal operacional/retomada após crash e todos os demais gates. Nenhuma tarefa/origem promovida:18/55,37 abertas,10/40/13 e aceite not-attested.


## Finalizador do host e recibos sem confirmação — 7.3–7.5/8.2 parciais

`terminal-host-finalizer-contract.md` acrescenta correlação da finalização com a preparação aceita, posse/escopo/sinal atuais e referências físicas estáveis. O journal guarda recibos de resultado sem ACK, recusa alteração, permite retry somente de metadados e exige confirmação antes do teardown/close. Limpeza privada fica adiada quando o próprio recibo ainda precisa ser confirmado; exclusão explícita de perfil remove a fila dona sem recriar dados.

O callback real aparece quando journal.finalize e deliverTerminalResult estão disponíveis. O main ainda não fornece a entrega e a descoberta padrão permanece bloqueada. A prova de13 variantes usa chat/runtime/CDP/Rust/coordenadores/worker/finalizador reais, com modelos/consentimento/sink controlados; não atesta saída renderizada, publicação durável de UI, continuação ou app.shutdown completo. O sinal dedicado impede publicação depois de timeout/cancelamento mesmo se a escrita terminar. Falha do sink após persistir não é corrigida pelo retry de filesystem; isso permanece no trabalho de entrega. Relatórios em `docs/evidence/complete-agent-architecture/terminal-host-finalizer/` preservam o audit anterior e os limites do candidato. Mantidos18/55,37 abertas,10/40/13, aceite not-attested e todos os demais critérios.


## Superfície de resultados e leitura explícita — 7.3–7.5/8.2–8.3 parciais

`terminal-result-delivery-contract.md` acrescenta envelope v2/ACK de leitura, migração v1 como não lido com backup exato, proteção de concluídos não lidos e inbox normal durável/privada em memória. Os canais e preload específicos usam o próprio sender/partição e descartam contexto obsoleto. O painel mostra status e confirmação de leitura separada do objetivo; pending não é concluído pelo ACK. Projeções privadas sobrevivem ao cleanup da tarefa até leitura/encerramento da sessão, sem alterar arquivo normal.

A prova em `docs/evidence/complete-agent-architecture/terminal-result-delivery/` inclui componente React renderizado, preload/IPC/Worker/perfis reais e leitura de outro processo, com shell/recibos de fixture. A screenshot foi inspecionada e a revisão React aplicada. Não é App completo, tarefa/modelo real, restore ou pacote instalado. O main instala leitura/ACK e lifecycle da inbox, mas ainda não passa deliverTerminalResult ao chat. Retomar pela ligação de publicação e preflight de capacidade junto à continuação segura, sem reimplementar a superfície inicial; preservar todos os gates de7/8/9/10/11. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested.


## Continuação terminal explícita no Rust/SDK — 7.1/7.4/8.2 parciais

`terminal-task-continuation-contract.md` registra a variante negociada de agent_resume com zero extensão, correlação ao resultado pending/uncertain e destino do mesmo perfil. Rust preserva orçamentos/ledger e exige observação nova antes de planejar; SDK valida recibo/ACK/contadores antes de promover metadados e conserva a barreira awaiting_observation. Retry exato não repete a ação. A prova de protocolo usa sidecar/SDK reais com planner/recibos sintéticos, sem continuação física pelo host/UI.

Relatórios em `docs/evidence/complete-agent-architecture/terminal-task-continuation/` preservam o audit anterior. Retomar pela seleção/autorização real do destino, reconexão e observação no runtime/UI, objetivo sanitizado e publicação/preflight no main; manter close-window padrão bloqueado. Journal operacional/restore, isolamento privado integral, app.shutdown/quit/OS, avaliações reais e distribuição conservam critérios completos. Mantidos18/55,37 abertas,124/63,10/40/13 e aceite not-attested; nenhum checkbox/origem promovido. A revisão proposta de proposal/design/tasks não é aplicada por este incremento.


## Continuação pelo runtime em nova janela — 7.1/7.4/8.2 parciais

`terminal-runtime-continuation-contract.md` descreve resumeTerminal com objetivo/estratégia sanitizados de sessão, cópia antes de awaits, guarda física fornecida pelo host e primeira observação anterior a estratégia/planejamento. O callback terminal fornece contexto separado do recibo mínimo; o host valida e encaminha sem gravá-lo no worker/journal. Main liga assertTerminalResultCapacity antes/depois da preparação, mas continua sem deliverTerminalResult e sem descoberta padrão close-window.

A prova Electron/CDP/Rust usa chat/finalizador e runtime reais, com duas variantes e escolha de destino/modelos/consentimento/sink controlados. Confirma mesma tarefa, novo contexto, orçamento preservado, destino negativo sem assumir/cancelar a tarefa e nenhum replay do fechamento. Não é seleção autorizada pelo produto, UI ou restauração após crash. Relatórios em `docs/evidence/complete-agent-architecture/terminal-runtime-continuation/` preservam o audit anterior. Retomar por store/lifecycle do contexto, seleção/autorização/IPC/UI e publicação no main; todos os demais critérios de7/8/9/10/11 permanecem. Mantidos18/55,37 abertas,124/63,10/40/13 e aceite not-attested. Planejamento proposto permanece sem aplicação.


## Continuação de sessão pelo host e IPC/UI — 7/8 parciais

`terminal-session-continuation-contract.md` registra o store volátil por perfil/partição, claim/adopção sem replay, captura pós-entrega e descarte por lifecycle/sidecar. O host seleciona a aba ativa do caller confiável e entra no chat/runtime real com objetivo sanitizado e guarda física. Main instala store, lifecycle e IPC, conservando deliverTerminalResult ausente e descoberta padrão close-window bloqueada.

A lista separada de continuações mantém a opção de retomada depois da leitura explícita do recibo. Só projeta metadados, sem objetivo/estratégia/escopo. A prova nativa de host usa chat/CDP/Rust reais com duas variantes e gesto/modelos/consentimento/sink controlados; a prova separada de componente React/preload/IPC/worker/store tem callback de continuação de fixture e screenshot inspecionada. Não se alega um E2E completo pelo App ou inferência real. Relatórios em `docs/evidence/complete-agent-architecture/terminal-session-continuation/` preservam o audit anterior. Retomar por publicação integrada e gates reais de shutdown/quit/renderer/OS, journal operacional/restore, isolamento privado integral e todos os demais critérios. Mantidos18/55,37 abertas,124/63,10/40/13 e aceite not-attested; planejamento proposto permanece separado.


## Publicação instalada e App real com fechamento manual — 7/8/9 parciais

`terminal-result-publication-contract.md` registra deliverTerminalResult ligado à inbox compartilhada do main e a capacidade física explícita terminalWindowCloseEnabled, false no main. Serviço instalado não libera descoberta. O gate final continua dependente da restauração de AgentTask após fechar a última janela e dos critérios completos de lifecycle/OS, sem reduzir o desenho a tarefas complete.

A prova de publicação entra pelo chat e usa inbox/journal/store/Rust/CDP/coordenadores reais em seis variantes, com modelos/consentimento/notificação/erro controlados. A prova separada do App inicia o main real do checkout, renderiza e marca como lido um recibo histórico sintético, depois fecha a última janela manualmente por closeWindow, observa exit0, session-end e sidecar encerrado. Não é ação terminal do agente durante quit, restauração, diálogo OS, inferência real ou pacote instalado. Screenshot do renderer da App inspecionada. Relatórios em `docs/evidence/complete-agent-architecture/terminal-result-publication/` preservam o audit anterior. Restam integração/habilitação completas, journal operacional/restore e todos os demais critérios. Mantidos18/55,37 abertas,124/63,10/40/13 e aceite not-attested; planejamento proposto permanece separado.


## Diálogo beforeunload real e tempo humano — 8.2/9.3 parciais

`terminal-beforeunload-os-contract.md` registra a correção de dois timers: espera de destruição da aba e confirmação física da janela agora excluem o período do diálogo síncrono e retomam a mesma duração limitada depois da escolha. Cancelamento, autoridade e proteção global de30s não são estendidos; observadores pertencem ao WebContents original e são retirados no finally.

A prova interativa macOS usou mcp__cua_repl nos botões reais Ficar/Fechar, sem escolha de smoke ou diálogo substituído. A execução final preservou janela/aba e suspendeu após Ficar, e concluiu o fechamento após Fechar com espera deliberada maior que5/10s, uma proposta por cenário e nenhum replay. Chat/CDP/Rust/coordenadores/journal são reais; modelos/consentimento/sink são fixtures. Não é pacote instalado, Windows/Linux, inferência real ou ação terminal durante main.shutdown/quit. Evidências em `docs/evidence/complete-agent-architecture/terminal-beforeunload-os/` preservam o audit anterior e delimitam a observação nativa sem screenshot de arquivo. Main continua com capacidade física false até restauração/aceitação completas. Mantidos18/55,37 abertas,124/63,10/40/13 e aceite not-attested; planejamento proposto permanece separado.


## Componente de checkpoint operacional — 7.3–7.5 parciais

`operational-checkpoint-core-contract.md` acrescenta schema fechado e journal SQLite normal/privado, CAS/cópia anterior, limites/exclusão e restauração do core suspenso com gate de decisão/observação. Testes com saída de processo antes/depois de COMMIT preservam o estágio DispatchReserved sem fila ou replay. Backup anterior corrompido/recuperado não pode restaurar orçamento desconhecido. Texto ainda exige minimização no host; informação removida declarada impede continuar.

O componente ainda não está instalado no AgentService, nem há listagem/retomada no protocolo/UI ou reconstrução integral de AgentTask. Próximo trabalho: produzir projeções sanitizadas normal/privadas no host/sidecar, persistir nas fronteiras de despacho/avaliação, reconstruir ledger/orçamentos com novo escopo/observação e provar crash pelo produto/lifecycle. Main mantém fechamento físico false. Relatórios próprios em `docs/evidence/complete-agent-architecture/operational-checkpoint-core/`;18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados, sem aplicar o diff pendente de planejamento.


## Projeção nativa, histórico de repetição e journal tipado — 7.3–7.5 parciais

`operational-task-projection-contract.md` acrescenta produtor/reconstituição do AgentTask, minimização explícita de textos e preservação das4096 comparações separadas do ledger curto. O registro retira comandos, alvos e autoridade antiga. O journal tipado vincula o arquivo ao tipo, com migração v1→v2, backup verificado, rollback e recusa de versão futura embutida. A retomada comum não amplia orçamento enquanto a barreira de recuperação estiver fechada.

São APIs de componente, ainda sem instalação nas fronteiras reais do AgentService, minimizador do registro privado vivo, novos pedidos de protocolo ou admissão/IPC/UI/lifecycle de restauração. As provas usam SQLite e estruturas Rust reais com ação/minimizador sintéticos. Retomar por essa instalação e pelas gravações/reconciliação de crash; não refazer a projeção nem confundir roundtrip de estrutura com restauração completa do produto. Relatório próprio em `docs/evidence/complete-agent-architecture/operational-task-projection/`;18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados. Revisão de planejamento pendente continua separada.


## API de gravação operacional Rust/SDK — 7.3–7.5 parciais

`operational-checkpoint-write-contract.md` instala agent_checkpoint no AgentService/bootstrap, com preparação sem arquivo, minimização obrigatória no host, hash da fonte refeito antes do commit, estado Rust preservado, readback/CAS e retry só de metadados. SDK valida fase/escopo/hash antes de ACK/eventos e exige guarda física do caller. Normal usa perfil existente; privado é memória do broker. O probe usa binário/SDK/SQLite reais e leitor Python independente; o roundtrip cobre23 operações e snapshot em Planning/WaitingApproval/Executing com ação/avaliadores de fixture.

Não há hooks automáticos do runtime/chat, minimizador do registro vivo, modo vinculado ao agent_start, reserva durável de todos os dispatches, restauração/admissão/IPC/UI ou lifecycle/retenção completos. A memória L2 da tarefa privada ainda exige correção própria antes de alegar privado integralmente em memória. Retomar por essa vinculação e por drenagem/revogação/limpeza; não confundir API funcional ou nova tarefa privada após restart com recuperação completa. Evidências em `docs/evidence/complete-agent-architecture/operational-checkpoint-write/`;18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados. Fechamento físico padrão segue false e o diff pendente de planejamento não foi aplicado.


## Armazenamento na admissão — incremento parcial

`agent.task-storage.v1` negocia storage_scope fechado no agent_start/agent_started, sem nova operação. Modo imutável, perfil/partição correlacionados antes de ACK/eventos, seleção pelo ProfileContext confiável no chat; privado sem capacidade é recusado antes de planejamento. Normal explícito usa SessionStorage configurado; privado/omitido usam L2 em memória e checkpoint deve concordar com o modo. Projeção preserva modo opcional para compatibilidade histórica. Ver `agent-task-storage-scope-contract.md`; hooks duráveis/restore/lifecycle/retenção continuam ausentes.


## Callback de minimização operacional vivo

`AgentPrivateInputs.checkpointMinimizer` fornece o minimizador síncrono ao SDK com vínculo copiado de tarefa/perfil/aba e registro consultado a cada texto. Revogação e transferência invalidam callbacks antigos; selagem terminal só conserva redação. Dados removidos/referências exigem nova informação, não replay ou autoridade. Prova SDK/Rust/SQLite em `live-checkpoint-minimizer-contract.md`; guarda física de fixture, sem instalação automática no chat/runtime nem nova capacidade de restauração.


## Finalidade de reserva durável no checkpoint

`agent.checkpoint-dispatch.v1` permite dispatch_action_id externo em prepare/commit de agent_checkpoint. Broker vincula finalidade/fonte e projeta DispatchReserved; handler só promove após commit/readback/cancelamento. Resposta e ACK correlacionam ação/geração antes de estado/eventos no SDK. API comum e23 operações preservadas. Retry exato de metadados não autoriza repetir ação; reserva/captura automática do runtime ainda não instalada. Ver `durable-dispatch-reservation-contract.md`.


## Captura automática e suspensão de falha operacional

Main habilita operationalCheckpointsEnabled; chat fornece storage/guarda física e runtime usa automatic_operational_capture.ts. Admissão e scope transfer são capturados após posse/registro; mutações retornam após captura; executor aguarda reserva e revalida o documento. Falha bloqueia novos passos. agent.operational-capture.v1 estende agent_pause com operational_failure para Suspended/ResourceUnavailable, sem nova operação. SDK valida antes de ACK/eventos. Core conserva orçamento e fecha gate; emergência redige texto e preserva objetivo sanitizado da mesma revisão, sem afirmar disk confirmado se write falhar. Cancelamento explícito relê fechamento de registros existentes. Ver automatic-operational-capture-contract.md; restore/lifecycle/retenção e planejamento em voo seguem abertos.


## Retenção operacional transacional — 7.3 parcial

`operational-terminal-retention-contract.md` registra retenção sob pressão no commit real do broker: só registro terminal atual válido e sem vínculo ativo é removível, na mesma transação da inserção. Ordem lexical por ID, limite32; falha de inserção desfaz remoção. Suspensão/atividade, corrupção, versão futura e escopo incompatível permanecem preservados; retry exato não remove outra linha.

Testes Rust verificam segurança e rollback. Probe SDK/binário/SQLite com leitor Python prova32 cancelamentos nativos, retenção/restart,33 tarefas privadas sem alterar journal normal e recusa sem remoção na fixture declarada de journal cheio de suspensos. Não há browser/modelo real ou recuperação pelo produto nessa prova. Evidências em `docs/evidence/complete-agent-architecture/operational-terminal-retention/`. Restam exclusão/revogação/encerramento privado/drenagem e recuperação completa.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e diff de planejamento pendente preservados.


## Revogação nativa e hooks reais de teardown — 7.3–7.5 parciais

`native-storage-revocation-contract.md` registra operação administrativa nativa/SDK, retirada de tarefas/cores/bindings/journals/cancelamentos e tombstones limitados de escopo/IDs vivos. Normal persiste revogação, remove só linhas do perfil e bloqueia writers L2/SessionStorage abertos; privada é exata por perfil/partição e volátil. Main aguarda ACK antes de remover diretório/liberar sessão; falha mantém cleanup pendente.

Rust/SDK/SQLite/Python comprovam isolamento e restart; App real do checkout comprova create/delete IPC, hook nativo, veto por versão de journal injetada e retry. Seed é histórico de processo externo, não tarefa ativa do main; janela privada/agent terminal/restore/modelos/pacotes não são provados pelo smoke. Evidências em `docs/evidence/complete-agent-architecture/native-storage-revocation/`. Faltam lifecycle/drain completos, recuperação pelo produto e orçamento em voo; demais gates preservados.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false, diff de planejamento não aplicado.


## Cancelamento por escopo antes do ACK e janela privada real — 7.3–7.5 parciais

`scoped-storage-drain-contract.md` liga leitor IPC a flags de tarefa/pedido com intenções limitadas e sem expulsão. Registro/vínculo tardios observam revogação; somente perfil/partição afetados são cancelados. Remoção/ACK continuam seriais. Probe SDK/Rust/HTTP retido comprova cancelamento antes de resposta/proposta e liberação nas três variantes normal/privada/legada vinculada.

Smoke separado do App real fecha/reabre privado, observa clearStorageData/partição nova, ausência do valor localStorage anterior e do sentinel no userData após shutdown, mantendo o mesmo sidecar e perfil normal. Não há tarefa ativa do main nesse smoke; as duas provas não substituem essa integração. Evidências em `docs/evidence/complete-agent-architecture/scoped-storage-drain/`. Faltam chat/runtime/PrivateInputs/lease/finalizador em teardown ativo, recuperação do produto, orçamento durável em voo e demais gates.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e planejamento pendente preservados.


## Chat privado ativo drenado antes do fechamento — 7.3–7.5/8.2 parciais

`host-scoped-chat-drain-contract.md` vincula lease ao perfil/partição/janela nativos e aguarda finally/PrivateInputs antes do fechamento manual de abas e da liberação de sessão/perfil. Janela alheia não é cancelada; proteção terminal já concedida conserva prazo. Cancelamento retira checkpoint volátil e valores privados antes da lease, sem reinstalar suspensão por progress tardio.

Planejamento textual agora recebe sinal mesmo sem recovery image; macro/avaliações externas e fast conversation usam transporte cancelável por request ID. App real do checkout com provider local retido comprova chat/runtime/tarefa nativa/captura automática, fechamento manual durante planejamento sem ação, cleanup/busy false, nova partição e ausência do sentinel/journal/L2 persistentes; variante de conversa não admite tarefa nem prepara atribuição privada. Modelo é fixture sem resposta. Evidências em `docs/evidence/complete-agent-architecture/host-scoped-chat-drain/`. Restam ModelChat/ShowUI locais reais, todos os interleavings/falhas/quit/terminal/OS, recuperação pelo produto, orçamento durável em voo e demais gates.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e planejamento pendente preservados.


## Orçamento de planejamento persistido antes da inferência — 7.3/7.4 parciais

`durable-planning-budget-contract.md` negocia reserva nativa após o primeiro commit minimizado. Proposta/revisão de assistência/revisão de repetição aguardam save/CAS/readback do uso/teto, preservando texto previamente sanitizado; falha suspende sem refund e sem chamar o modelo. Linha/journal ausente após ativação não permite downgrade.

Probe SDK/Rust/HTTP retido/SQLite Python comprova consumo local+externo durante inferência, SIGKILL e registro preservado após restart sem instalação implícita, além de linha removida que veta inferência. Provider é fixture sem saída de modelo e não há browser ou restore do produto nessa prova. Smokes automáticos/App são regressões separadas. Evidências em `docs/evidence/complete-agent-architecture/durable-planning-budget/`. Restam ledger/contadores completos em voo, lifecycle/interleavings, recuperação admitida/IPC/UI/observação/autorização novas e dado redigido, além de todos os gates reais/de distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; fechamento físico main false e planejamento pendente não aplicado.


## Progresso tipado persistido entre reparos internos — 7.3/7.4 parciais

`durable-planning-progress-contract.md` negocia contadores de tentativa antes da reserva/transporte e grava os contadores/sinais atuais após os15 pontos internos de falha de planejamento. Projeção tipada é comum ao checkpoint integral; gravação falha suspende sem refund/reset/continuação. Textos continuam os previamente minimizados, sem resposta bruta nova do modelo.

Probe SDK/Rust/HTTP/Python/SQLite verifica três chamadas, duas falhas/sinais, resposta inválida conhecida ausente do checkpoint, retry em voo e SIGKILL/restart sem tarefa instalada implicitamente. Não prova browser, modelo real ou restauração operacional pelo produto. O probe anterior reconhece a escrita adicional de falha local antes do fallback. Smokes automáticos/App são regressões separadas. Evidências em `docs/evidence/complete-agent-architecture/durable-planning-progress/`. Restam ledger textual completo/estágios e admissão/listagem/decisão/IPC/UI/observação/autorização novas/dado redigido, lifecycle e todos os gates reais/de distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; fechamento físico main false e planejamento pendente não aplicado.


## Catálogo operacional normal sem admissão — 7.4 parcial

`operational-recovery-catalog-contract.md` negocia consulta host/SDK/nativa de snapshot readonly do journal normal existente: até32 registros validados active/suspended, objetivo minimizado, informação faltante, budget, revisão/digest e proprietário vivo. Privado/terminal não aparecem; vazio não cria arquivo e erros de integridade/schema/escopo legado não simulam vazio. Não migra nem instala tarefa.

Probe SDK/Rust/SQLite/Python confere registros inalterados, isolamento, redaction/needs-input, revisão/digest, proprietário antes/depois de restart, sem tarefa instalada; também traversal, ausência, corrupção/schema futuro/modo legado e revogação após restart. Não há modelo/browser/UI/restauração pelo produto. Evidências em `docs/evidence/complete-agent-architecture/operational-recovery-catalog/`. Próximo: decisão/admissão atômica com token/ownership/contexto atuais e ligações host/IPC/UI, observação/autorização novas, dado redigido solicitado novamente e resultado incerto sem replay; demais critérios conservados.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e planejamento pendente não aplicado.


## Admissão nativa suspensa com ACK próprio — 7.4 parcial

`operational-recovery-admission-contract.md` liga seleção explícita ao source token/budget/estágio e destino informado pelo host. Claim suspenso CAS/readback precede instalação de storage/registries/flag/tarefa; retry exato só devolve metadados. A24ª operação tem ACK e recibo validados antes de contexto/eventos; escopo fica reservado contra concorrentes. Operações comuns não liberam observação/planejamento/checkpoint/aprovação/retomada; consulta/cancelamento seguem disponíveis.

Probe SDK/Rust/SQLite/Python após restart confere consumo não zero, rejeições sem claim, ACK/claim/budget/piso, retry sem escrita, bloqueios e cancelamento persistido; a leitura de disco ocorre após ACK e não observa fisicamente commit→instalação. Testes CAS/intent/cancel/ACK delimitam a ordem e falhas. Sem modelo real/browser/UI/destino Electron ou execução retomada. Roundtrip agora24 operações; contagens23 anteriores são históricas. Evidências em `docs/evidence/complete-agent-architecture/operational-recovery-admission/`. Restam reconciliação dedicada/nova observação/dado redigido/autorização, resolver destino real e ligar host/IPC/UI/runtime, além de todos os gates.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e planejamento pendente não aplicado.


## Observação dedicada sem liberar recuperação — 7.4 parcial

`operational-recovery-observation-contract.md` negocia binding de claim/janela/revisão em agent_observe, mantendo24 operações. Perfil/aba/piso de geração e fonte persistente atuais são conferidos antes da validação compartilhada. Resposta/ACK suspensos vinculados são validados antes de contexto/eventos; cache de recibos limitado e retirado no cleanup. Efeito histórico incerto permanece pendente, core URL/comando vazios e gate fechado. DOM novo é transitório, sem checkpoint ou consumo de budget.

Probe SDK/Rust/SQLite/Python após restart confirma nova geração, suspensão, registro inalterado/sentinel conhecido ausente, recusa de geração/claim externos alterados e retry de admissão após observar, cancelamento persistido e planejamento bloqueado. Componentes usam fonte Authorized sintética; probe usa planning/suspended, sem efeito físico ou modelo real. Evidências em `docs/evidence/complete-agent-architecture/operational-recovery-observation/`. Restam avaliação/reconciliação independente, informação redigida/autorização/persistência minimizada antes de liberar gate e ligações host/IPC/UI/runtime/destino real/lifecycle; todos os demais gates permanecem.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e planejamento pendente não aplicado.


## Avaliação transitória do objetivo durante recuperação — 7.4 parcial

`operational-recovery-goal-assessment-contract.md` acrescenta variante negociada de agent_completion_assessment, mantendo24 operações. Confere claim persistente, escopo e observação atuais, valida contrato de avaliação com evidência textual vinculada, deduplica por observação e invalida com nova captura. SDK confere digest tipado/ACK/estado/contadores antes de aceitar contexto/eventos. Complete não encerra a tarefa: efeito histórico, gate, orçamento e journal permanecem preservados; avaliação bruta fica somente em memória.

Quatro testes Rust,18 SDK e probe SDK/Rust/SQLite/restart usam avaliações declaradas de fixture; não comprovam modelo independente, efeito físico ou restauração pelo produto. Evidência própria em `docs/evidence/complete-agent-architecture/operational-recovery-goal-assessment/`. Restam avaliação independente real e efeito histórico com toda evidência aplicável, dado redigido, minimização/persistência/autorização antes de liberar gate, host/IPC/UI/runtime/destino real e todos os critérios integrais de journal/lifecycle/modelos/distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e rascunhos de planejamento não aplicados.


## Contexto e efeito histórico incerto na recuperação — 7.4 parcial

`operational-recovery-effect-assessment-contract.md` negocia variantes de agent_get_state e agent_effect_assessment, mantendo24 operações. Contexto sanitizado declara before original indisponível; expectativa/hash e referências históricas não são comando/autorização. Avaliação só admite uncertain com impacto atual e evidências vinculadas. SDK confere escopo/digests/estado/ACK sem action histórica executável antes de contexto/eventos; consulta comum não aceita variante recovery. Primeiro efeito invalida objetivo anterior; retry idêntico preserva objetivo posterior. Observação nova/cancelamento retiram ambos. Gate/efeito causal incerto/budget/journal permanecem preservados.

Quatro testes Rust,32 SDK e probe SDK/Rust/HTTP/SQLite/restart usam proposta/consentimento/avaliações declaradas de fixture; fonte Authorized real no serviço sem comando físico. Evidência própria em `docs/evidence/complete-agent-architecture/operational-recovery-effect-assessment/`. Não comprovam raciocínio real, confirmação causal, UI ou restauração pelo produto. Restam avaliador real de impacto/objetivo com evidência aplicável, dado removido, minimização/persistência/autorização e finalização antes de liberar gate, host/IPC/UI/runtime/contexto real e todos os critérios integrais de journal/lifecycle/modelos/distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e rascunhos não aplicados.


## Finalização minimizada da recuperação — 7.3/7.4 parciais

`operational-recovery-finalization-contract.md` negocia variante de agent_checkpoint dentro das24 operações. Prepara sem escrita/gate, minimiza no host e revalida avaliações/claim/dono/budget antes de CAS/readback e instalação Planning/Completed. Incerteza histórica permanece no ledger, sem comando/aprovação/aprendizado ou avaliação bruta persistidos. Linha durável Suspended conserva recibo recuperável até confirmação de entrega pelo produto. Retry exato pós-interrupção/ACK perdido não cria revisão ou replay; fonte/escopo/fase/registro alterados são recusados. Informação indispensável removida bloqueia retomada.

Cinco testes Rust,26 SDK e dois probes SDK/Rust/HTTP/SQLite/restart usam proposta/consentimento/avaliações declarados de fixture, sem despacho físico ou modelo real. Evidência própria em `docs/evidence/complete-agent-architecture/operational-recovery-finalization/`. Restam registros/leases Electron, avaliadores reais e evidência aplicável, reobtenção de dados, host/IPC/UI/runtime, entrega confirmada/checkpoint terminal e todos os critérios integrais de journal/lifecycle/modelos/distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false, rascunhos não aplicados.


## Host físico e liberação da reserva recuperável — 7.4 parcial

`operational-recovery-host-boundary-contract.md` acrescenta liberação administrativa do proprietário suspenso, com recibo original e sem cancelar/gravar journal; stale callback não retira claim novo. Lease do destino confere registros/sessão física/lifecycle/documento/interação/origem; catálogo readonly é instalado no main/preload com autoridade de shell/perfil e sem consulta normal em privado. Snapshot de destino é consultivo, readquirido na decisão futura.

Três testes Rust,56 TS, probe SDK/Rust/SQLite/restart, componente Electron real e bootstrap/main/React/preload/IPC reais comprovam a fronteira. Evidências em `docs/evidence/complete-agent-architecture/operational-recovery-host-boundary/`. Não são restauração pelo chat/executor/UI, modelo real, pacote instalado ou todos os interleavings. Restam decisão/lease persistente, aquisição/avaliações/input/finalização/handoff e entrega confirmada na mesma tarefa, com todos os demais gates.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e rascunhos não aplicados.


## Recuperação operacional ligada ao chat/runtime — 7.4 parcial

`operational-recovery-runtime-contract.md` conecta seleção explícita no IPC/preload e lease física mantida à entrada existente de chat/runBrowserTask. Admissão/observação/contexto, impacto atual independente com efeito histórico incerto, objetivo atual e finalização durável preservam a tarefa/revisão/orçamento. Capture normal inicia somente após handoff; resultado complete mantém recibo durável recuperável até confirmação de entrega. Falhas não cancelam o checkpoint por ID antigo; liberação usa recibo original após liquidação de chamada local em voo. ACK perdido pode exigir reconciliação adicional, sem promessa de rollback.

Quinze testes de runtime e14 IPC; smoke Electron/preload/IPC/chat/runtime/DOM/CDP/SDK/Rust/SQLite/restart reais com modelos/páginas/registro inicial de fixture. Relatório em `docs/evidence/complete-agent-architecture/operational-recovery-runtime/`; não atesta raciocínio real, seleção UI renderizada, entrega terminal confirmada, todas as corridas ou pacote instalado. Próximos critérios: UI/estados, reentrada segura de informação removida, evidência visual/nativa vinculada, entrega/terminal ACK, reconciliação de admissão/commit sem ACK e handoff, matriz integral de journal/ledger/lifecycle e demais modelos/distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; fechamento físico padrão false, planejamento pendente inalterado.


## Seleção explícita de recuperação no painel — 7.4/8.3 parciais

`operational-recovery-ui-contract.md` acrescenta OperationalRecovery ao ChatPanel existente. Perfil/partição, descarte de resposta tardia, clique único, busy/destino/dono/input e mensagens en/pt-BR protegem a seleção explícita; consulta/render não admite tarefa, privado não consulta normal e erro não vira vazio. Atendimento do pedido não é conclusão.

React/preload/IPC/lease/chat/runtime/DOM/CDP/SDK/Rust/SQLite/restart reais com modelos/páginas/registro inicial de fixture; prova separada do bootstrap/main/ChatPanel real, catálogo semeado por processo independente, destino/controle visíveis, duas sessões privadas e shutdown. Capturas inspecionadas em `docs/evidence/complete-agent-architecture/operational-recovery-ui/`. O main smoke não executa tarefa restaurada; a captura CDP mostra renderer, não a WebContentsView nativa. Não é aceite de modelo/instalação/performance.

Restam reentrada segura de informação, evidência visual/nativa vinculada, posse/ACK perdido/handoff, confirmação durável de entrega e todos os demais estados/eventos/trilha/journal/lifecycle/modelos/distribuição.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; fechamento físico padrão false; planejamento pendente inalterado.


## Entrega vinculada ao resultado completo na recuperação — 7.4/8.3 parciais

`operational-recovery-delivery-contract.md` liga a resposta complete imediata ao recibo de renderer: corpo React visível/exato e SHA UTF-8/nonce de mensagem, main-frame/perfil/janela/aba/view/document/lifecycle/control atuais. O host conserva ownership/minimizador e só então usa checkpoint terminal com prova nativa da finalização. Rust exige recibo/fonte/scope/budget exatos; checkpoint comum não encerra esse caminho. SDK conserva somente commits minimizados para retry de metadados, sem replay/reset. Timeout sem ACK preserva linha Suspended; cancelamento tardio não promete rollback de commit já linearizado.

Quatro testes Rust/40 TS, SDK/Rust/HTTP/SQLite/Python/restart, React ChatPanel/preload/IPC/chat/runtime/DOM/CDP reais com modelos/páginas/registro inicial/inbox terminal vazio de fixture. Texto Unicode confirmado; painel oculto/texto divergente não gravam terminal. Committed Completed sai do catálogo após restart, e os não entregues permanecem recuperáveis. Evidências em `docs/evidence/complete-agent-architecture/operational-recovery-delivery/`. Bootstrap principal separado confere composição/lista/ciclo privado/shutdown, sem tarefa recuperada ativa ou inferência real.

Completar a mesma garantia quando uma recuperação pending/uncertain prossegue no loop comum e conclui novas ações, além de reentrada segura de informação, evidência visual/nativa, posse/ACK perdido/handoff/renderer ausente, entrega/outbox e todos os demais journal/ledger/lifecycle/modelos/distribuição. Não é leitura humana, consentimento nem atestado de oclusão OS universal.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; main físico false, planejamento pendente inalterado.


## Entrega após continuação da recuperação — 7.4/8.3 parciais

`continued-recovery-delivery-contract.md` estende o recibo de renderer à recuperação pending/uncertain que executa novas ações antes de concluir. O commit comum conserva Suspended/last_delivery=complete e vincula o snapshot atual; confirmação dedicada exige esse recibo, fonte, estado, janela/scope e orçamento exatos. SDK mantém linhagem e rejeita prova antiga/adulterada/tardia antes de eventos. Runtime/chat entregam o recibo após captura automática, também na retomada comum; falha do callback não cancela o checkpoint. Aprendizado de sucesso recuperado fica suspenso antes da entrega.

Três testes Rust e17 TS adicionais, prova SDK/Rust/HTTP/SQLite/Python/restart (recibo operacional e renderer sintéticos), mais componente Electron com ChatPanel/preload/IPC/lease/chat/runtime/ActionAgent/HumanInteraction/DOM/CDP/Rust/SQLite/restart reais. Enter gera exatamente um evento trusted por tarefa e revela o recibo; novo orçamento é conservado, recibo original recusado, confirmação terminal depende de corpo exato/visível. Painel oculto/texto divergente conservam recuperação. O harness configura foco CDP/inicial e canvas positivo fora do painel; modelos/consentimento/páginas/registro inicial/inbox são fixtures. Não prova gerenciamento de foco, clique ou tarefa restaurada ativa do main completo; hipótese de correção de mouse foi descartada após prova isolada também perder ACK inicial.

Evidências em `docs/evidence/complete-agent-architecture/continued-recovery-delivery/`. Completar reconciliação do dono sem ACK, reentrada segura, testemunho visual/nativo, ACK perdido/handoff/renderer/lifecycle e demais critérios integrais. Permanecem18/55,37 abertas,124/63,10/40/13 e aceite not-attested. Planejamento original pendente inalterado, fechamento físico padrão false. Relatórios históricos não foram reatestados.


## Retirada correlacionada do dono depois da entrega — 7.4/8.3 parciais

`recovered-delivery-owner-release-contract.md` acrescenta profile.recovered-delivery-release.v1 e uma administração privada, mantendo24 operações de tarefa com ACK. Leitura independente distingue Suspended recuperável de Completed entregue e confere toda a projeção nativa exceto textos minimizados/flags correspondentes. Só então retira o dono/bindings, sem gravar/cancelar o journal ou reset/replay. Cache nativo/SDK32 permite retry exato sem afetar nova admissão; revogação/perfil/conexão limpam metadados pertinentes. SDK confere envelope/seleção/disposição/revisão/hash antes de limpar ownership e protege também admissão aguardando ACK.

O finally externo do chat conserva busy/controle/lease até a liberação do cliente/recibo/janela capturados. Expiração, divergência e falha de preparação antes da publicação preservam a linha e permitem nova retomada explícita sem restart. Sete testes Rust/32 TS adicionais; nativo SDK/Rust/HTTP/SQLite/Python com readmissão mesmo sem ACK da liberação anterior, frame administrativo suprimido/deadline real5s e frame adulterado/retry, sem nova gravação. Componente Electron real usa ChatPanel/preload/IPC/lease/chat/runtime/ActionAgent/HumanInteraction/Enter trusted/DOM/CDP/Rust/SQLite: quatro ações iniciais, readmissão sem quinta ação, orçamento preservado e busy retido por gate de fixture. Modelos/páginas/consentimento/foco/registro inicial/inbox são fixtures; não é tarefa ativa restaurada pelo main completo, prova de clique/foco OS ou qualidade real.

Evidências em `docs/evidence/complete-agent-architecture/recovered-delivery-owner-release/`. Smokes anteriores esperam dono aposentado e continuam conferindo a linha durável; seus relatórios históricos permanecem intactos. Continuam obrigatórios recibos de admissão/finalização ausentes, conexão/renderer/crash/lifecycle/writers/modelos em voo, reentrada segura, testemunho visual/nativo e demais critérios integrais.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; main físico false e planejamento original pendente inalterado.

A readmissão validada permite geração0/nova aba apenas pelo contrato explícito, sem regredir revisão/orçamento. Token opaco de dono e scope detectam respostas tardias, enquanto leitura do mesmo dono pode atualizar metadados sem falsa recusa. Caches antigos são aposentados antes da linhagem nova; demais operações conservam a monotonicidade.


## Retry limitado e exato dos metadados de recuperação — 7.4 parcial

`recovery-metadata-retry-contract.md` usa a idempotência nativa existente para repetir uma vez o payload congelado da admissão ou da preparação/commit de finalização somente após timeout. Conexão, scope, dono e guard continuam válidos; abort, mudança de contexto e resposta inválida não repetem. Commit já minimizado não consulta o minimizador outra vez. Não há ação, avaliação, consentimento, orçamento ou prazo global renovados.

A liberação gated confere claim/perfil/aba/janela e admissão pendente antes do transporte, na recepção e depois da API; uma resposta antiga não apaga o novo dono. Onze casos SDK adicionais, prova SDK/Rust/HTTP/SQLite/Python/restart com três frames suprimidos/deadlines reais, payloads idênticos, minimização única e ACK gated segurado através de uma nova admissão real. O componente Electron ChatPanel/preload/IPC/lease/chat/runtime/ActionAgent/HumanInteraction/Enter trusted continua após as três perdas, com quatro ações iniciais e nenhuma ação extra na readmissão. Foco/modelos/aprovação/páginas/registro/inbox/supressão são fixtures; não é prova de modelo ou desempenho.

Evidências em `docs/evidence/complete-agent-architecture/recovery-metadata-retry/`. Dois timeouts consecutivos ou contexto/conexão perdidos após claim/commit continuam exigindo reconciliação explícita sem inventar recibo. Finalização Planning sem handoff, reentrada segura, testemunho visual/nativo e matriz integral de lifecycle/renderer/writers/modelos ainda são obrigatórios.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; main físico false, planejamento original e relatórios históricos intactos.


## Retirada nativa da tentativa sem recibo — 7.4 parcial

`recovery-attempt-abandonment-native-contract.md` prepara a administração privada pela fonte original de admissão. Catálogo existente e snapshot vivo/durável exatos precedem a retirada de dono suspenso ou finalizado intacto; fonte ausente/corrompida, orçamento/estado avançado e nova claim recusam. Nenhuma gravação/remoção de journal, replay ou reset ocorre; retry é limitado por32 metadados e revisão/hash atuais. Nove testes novos,416 Rust aprovados e um teste real ignorado; processo/stdin/stdout/SQLite/Python/restart com uma resposta de admissão suprimida passam. Páginas/avaliações e prazo300ms são fixtures do harness, não prazos reais do SDK.

A operação não é anunciada nem ligada ao produto: faltam identificador opaco anterior à admissão no SDK, correlação/posse/aposentadoria no handoff, negociação, cleanup runtime/chat e prova renderizada. Não tratar esse preparo nativo como fechamento de7.4, nem substituir perda dupla de ACK/renderer/lifecycle/qualidade/plataforma por transporte genérico. Evidências em `docs/evidence/complete-agent-architecture/recovery-attempt-abandonment/`; snapshot anterior preservado, smokes históricos não renovados.18/55,37 abertas,124/63,10/40/13 e not-attested preservados; planejamento original e main físico false intactos.


## Identidade da tentativa e cleanup integrado — 7.4 parcial

`recovery-attempt-cleanup-contract.md` negocia a administração nativa e cria identidade opaca antes da admissão. Fonte original/metadados limitados, conexão e encarnação atuais precedem transporte/aceitação/limpeza. Recusa mutação comum até handoff, recriação sobre dono conhecido, resposta contraditória ao estágio já aceito e callbacks antigos; cleanup em voo bloqueia novo avanço e é deduplicado. O runtime aguarda modelos locais em voo e reconcilia mesmo sem recibo, sem cancel por ID.

Probe SDK/Rust/stdin/stdout/SQLite/Python/restart perde ambas as respostas de admissão nos prazos reais10s; componente ChatPanel/preload/IPC/lease/chat/runtime/ActionAgent/HumanInteraction/CDP/SQLite/restart perde ambas as admissões e ambos os commits de finalização Planning sem nova ação, reset ou journal perdido. Mantém continuação/entrega exata/oculta/divergente e falha anterior à publicação. Páginas/modelos/avaliações/aprovação/foco/registro inicial são fixtures. Prova separada de bootstrap/main é catálogo/UI/privado/shutdown sem tarefa restaurada ativa.

Evidências em `docs/evidence/complete-agent-architecture/recovery-attempt-cleanup/`. Falha da própria administração/conexão permanece não confirmada. Reentrada de informação removida, visual/nativo vinculado, writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos e aceite real/plataformas continuam obrigatórios. Planejamento original e relatórios históricos preservados;18/55,37 abertas,124/63,10/40/13 e not-attested; main físico false.


## Readback durável antes da instalação viva — 7.4 parcial

`recovery-durable-readback-contract.md` conserva na admissão suspensa um testemunho transitório de scope/revisão/hash após readback minimizado exato, com digests de estado/fonte/planejamento calculados antes da escrita. Cancelamento posterior não abre execução; a administração pela fonte original só retira esse dono se snapshot e leitura durável independente ainda coincidirem. Não grava journal, renova orçamento, repete ação ou inventa associação pela revisão.

Seis novos testes Rust com hook determinístico existente, incluindo dispatcher/requisição tipada cancelada depois do readback e administração sem ACK/contexto/eventos; um teste SDK aceita stage finalized sobre admissão ainda gated. Testemunho ausente, estado/linha alterados, cancelamento/revogação e nova claim recusam. Regressões de processo/SQLite/Python/restart e componente renderizado têm modelos/páginas/aprovação/foco de fixture; não representam injeção desse intervalo em processo de produção ou qualidade real.

Evidência em `docs/evidence/complete-agent-architecture/recovery-durable-readback/`. Falha antes de readback confirmado continua não confirmada; conexão/administração, reentrada segura, visual/nativo e matriz integral de writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos permanecem obrigatórias, junto aos gates reais/plataformas.18/55,37 abertas,124/63,10/40/13 e not-attested preservados; planejamento original, relatórios históricos e main físico false intactos.


## Intenção de escrita e reconciliação independente — 7.4 parcial

`recovery-write-intent-contract.md` conserva antes do journal somente revisão/hash esperados e snapshot do dono suspenso. Save/readback falhos não provam rollback: leitura independente exige claim original exata para stage admitted ou linha pretendida exata + snapshot atual para finalized. O testemunho confirmado permanece separado, intenção é retirada após readback e execução segue fechada. Retry divergente não substitui intenção já comprometida; claim intacta permite nova observação dedicada e retirada sem depender da intenção antiga.

Oito testes Rust adicionais, com aborto SQLite real e hook cfg(test) entre save/readback. Probe SDK/Rust/SQLite/Python/restart confere payload/revisão/hash/backup após UPDATE recusado, retirada e reentrada/finalização no mesmo processo; contadores usados iniciais0 declarados. Componente ChatPanel/preload/IPC/lease/chat/runtime/CDP/Rust/SQLite com orçamento consumido sofre a mesma falha real de UPDATE e preserva journal/budget, sem nova ação e com busy liberado. Conserva variantes de ACK perdido/entrega anteriores; modelos/páginas/avaliações/aprovação/foco/registro/falhas são fixtures.

Evidências em `docs/evidence/complete-agent-architecture/recovery-write-intent/`. Leitura independente também falha permanece não confirmada. Toda a matriz I/O/conexão/administração/writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos, reentrada segura, visual/nativo e gates reais/plataformas continuam obrigatórios.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento original, relatórios históricos e main físico false preservados.


## Admissão interrompida e identidade nativa — 7.4 parcial

`recovery-admission-intent-contract.md` conserva até32 intenções sem dono, apenas fonte original/revisão/hash da claim antes de save. Interrupção antes/depois do readback não instala execução; leitura exata permite retry com uma claim ou administração sem escrita. Perfil aposentado limpa seus metadados, capacidade esgotada recusa antes de persistir e cache antiga só remove intenção correspondente.

O identificador privado attempt_id é negociado por agent.operational-recovery-attempt-id.v1, obrigatório no SDK/main de produção e opcional no protocolo inferior legado. Distingue tentativas que reutilizam a mesma fonte após aborto; eco alterado é recusado antes de promover estado. Não entra no journal/modelo/UI. Oito testes Rust e cinco SDK adicionais; processo SDK/Rust/SQLite/Python/restart rejeita UPDATE da claim, preserva registro/backup e recusa administração nativa antiga contra outro ID sobre a mesma fonte durável. Componente renderizado acrescenta a mesma falha de admissão com orçamento consumido, sem novo efeito/dono e liberando busy. Modelos/páginas/avaliações/aprovação/foco/registro/falhas são fixtures; interrupções após claim usam hooks cfg(test), não injeção no processo de produção.

Evidência em `docs/evidence/complete-agent-architecture/recovery-admission-intent/`. Indisponibilidade de leitura independente e matriz completa de conexão/administração/writers/renderer/crash/lifecycle/quit/concorrência/recursos/modelos, reentrada segura, visual/nativo e gates reais/plataformas continuam obrigatórios.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento original, relatórios históricos e main físico false preservados.


## Diagnóstico local real e geração com alvos atuais — 3.4/9.4 parciais

`local-model-goal-diagnostic-contract.md` registra a restrição de target_id no schema aos nós acionáveis da observação Rust atual, sem substituir autorização/enqueue/actionability. Um teste determinístico cobre conjuntos atual/substituído/vazio/não acionável; o probe opt-in executado com Qwen real comprova somente IDs permitidos no JSON, não proposta semanticamente utilizável ou entrega.

O corpus original novo de três casos/três rodadas terminou com seis reprovações, zero falso sucesso e nenhuma ação; os controles negativos atestam apenas ausência de falso sucesso, não investigação. A inferência existe dentro do planejamento nativo mesmo com hostAssessmentCalls0. O harness usa runtime/browser/CDP/SDK/Rust/SQLite reais, páginas/foco/registro/allowlist controlados, sem main/chat UI, Laya ou raciocínio visual. O smoke separado executa Qwen/ShowUI reais no checkout, sem atestar pacote instalado ou baseline de desempenho.

Variantes de desenvolvimento com avaliação inicial e schema de conclusão limitado/correlacionado produziram falsos sucessos e foram rejeitadas. Runtime e seus testes retornaram aos hashes do selo anterior; apenas a restrição de IDs permanece. Ensaios e limites de proveniência são preservados, sem classificá-los como holdout novo de aceite. Nenhuma tarefa integral fechada;18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento pendente, relatórios históricos e main físico false conservados.


## Cancelamento local real e retenção limitada — 4.7/7.4 parciais

`local-model-cancellation-contract.md` liga ModelChat/ShowUI ao reader/cancelamento nativos, prazo absoluto de conexão/envio/leitura e descarte de saída cancelada. O SDK aguarda resposta terminal ou ACK exato, conserva resultado incerto com ACK perdido/contaminado e reserva espaço limitado para cancel/shutdown. ModelClient encaminha sinal/prazo, reasoning copia campos limitados em fila de8 e a barreira não guarda a resposta anterior. Unload respeita tarefa fixada, agrega liberações, invalida preparação antiga e não declara recurso liberado após falha.

O probe corrente usa Qwen/ShowUI/llama/SDK/Rust/EmbeddedModels reais, imagem/prompts públicos sintéticos: início de processamento antes de abortar, nenhum output aceito, reutilização sem reload; cancelamento queued sem RPC, continuidade serial e ShowUI interrompido por unload; shutdown em inferência sem abort do chamador, exit0 e workers ausentes sem limpeza emergencial. Não é main/chat UI, entrega correta, preempção de carga/verificação, baseline de desempenho ou pacote instalado. Os primeiros probes com gramática inválida e o smoke inicial que permitiu planejador local/evaluador simulado inadequado foram preservados. O smoke revisado isola somente as propostas da fixture e usa estado físico independente no avaliador simulado; não transforma esse provider em raciocínio real.

A comparação textual local congelou12 casos/quatro contratos:48 inferências reais, nenhuma variante integralmente aprovada; melhor7/12 com dois falsos suportes e uma saída inválida. Não é holdout novo nem avaliador promovido. Matriz de carga/fila nativa/conexão/processos/perfis/buffers, recuperação real pela UI e qualidade/distribuição continuam obrigatórias.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento pendente e fechamento físico padrão false preservados.


## Cancelamento da preparação visual — 4.7 parcial

`local-model-preparation-contract.md` acrescenta sinal às consultas de verificação/prontidão e remove timers/listeners no cancelamento. Resposta de metadados aposentada não atualiza catálogo nem envia poll/carga/imagem posterior. Fechamento sem tarefa e último unpin cancelam trabalho visual; aquecimento de painel possui controle próprio, sem duplicação de preparação vigente ou finalizador antigo limpando a reabertura. Carga nativa já despachada continua aguardando resposta antes da rejeição, sem transporte de imagem após abort; não é preempção de carga/hashing nem confirmação de liberação GPU.

Regressões determinísticas e o probe `verify_local_model_preparation.cjs` distinguem preparação cancelada de carga já enviada. O probe usa SDK/status/carga ShowUI reais com barreiras de resposta declaradas, não inferência simulada como entrega. Relatórios de tentativas são preservados com seus hashes, assim como o audit anterior e a reprovação semântica. A primeira tentativa aguardava status instalado numa resposta que ainda podia estar verificando; a revisão só retém resposta instalada. A execução final também confere o nome exato da operação de consulta na recusa de duplicação.

Esse incremento não fecha toda4.7: fila nativa/visual, leases de perfis/tarefas, carga cancelável, morte forçada/descendentes, todos os buffers/captura e memória/sessão prolongada permanecem obrigatórios, junto a main/UI/qualidade/retomada e distribuição.18/55,37 abertas,124/63,10/40/13 e not-attested; originais de planejamento/flags do main preservados. Provas históricas não são renovadas por fonte nova.


## Concessão de uso dos modelos por chamada — 4.7 parcial

`local-model-task-leases-contract.md` substitui o booleano compartilhado por concessões locais opacas limitadas a32. Liberação duplicada/estrangeira/anterior encerrada não retira outro dono. Só o último dono permite unload ocioso/cooldown; force interrompe modelos sem apagar concessões ainda vivas. As rotas chat local/fallback/browser guardam o token e o liberam no finally; conversa/fallback também passam cancelamento ao ModelClient.

Regressões verificam preparação pendente com dois donos, teto/conservação após force e cancelamento de inferência cooperativa pela entrada real de chat antes de teardown. Prova real SDK/Qwen/ShowUI tem diretório próprio e confere ausência de unload normal após liberação duplicada de um dono durante processamento. Não é autorização de ação/perfil ou qualidade semântica; painéis agregados por janela, lifecycle/quotas/filas/carga cancelável, todos os buffers e memória/plataformas ainda precisam de prova.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento original e flags preservados.


## Residência agregada de painéis por janela — 4.7 parcial

`agent-panel-residency-contract.md` retira o estado global do último painel e o timer duplicado de IPC. Donos são BrowserWindows físicos ligados ao renderer/frame/perfil/partition atuais. Fechar um conserva os demais; navegação principal não same-document, crash e destruição retiram somente o dono capturado, removem listeners e não permitem finalizador antigo apagar reabertura. Dono existente conserva residência em closing/veto, sem admitir novo dono nesse estado. Registry inválido/inativo é podado na próxima atualização. EmbeddedModels conserva seu único cooldown e pins de tarefa.

Sete regressões e smoke Electron/preload/IPC/registry/EmbeddedModels/SDK/Qwen reais verificam normal/partition privada, chamada negada/inválida, inferência após fechar outro painel sem recarga, navegação, crash e destruição. Shell/extensões são wiring de fixture; Laya só observa notificações nesse smoke, sem prova ONNX nova. Closing/veto possui teste de contrato, não veto OS. A primeira prova é preservada; a final tem hashes do candidato atualizado.

Não fecha todo4.7: lifecycle completo e registry sem próxima atualização, filas/quotas, carga cancelável, processos descendentes/buffers/memória, UI/retomada/qualidade e distribuição continuam obrigatórios.18/55,37 abertas,124/63,10/40/13 e not-attested. Planejamento e flags do main preservados; relatórios históricos não renovados.


## Admissão nativa sem bloquear o reader — 4.7/10.8 parciais

`native-inbox-contract.md` substitui o send bloqueante da sync_channel64 existente por admissão não bloqueante com FIFO/reservas32 dados/64 controles/32 rejeições/1shutdown e tetos separados de bytes codificados. Reader registra cancelamento só antes de publicar pedido admitido; dados recusados recebem erro correlacionado sem autoridade. Reserva esgotada sinaliza cancelamento em voo, limpa fila e encerra admissão; não reverte efeito já iniciado nem cria fila de rejeições ilimitada.

Três testes Rust cobrem reservas/bytes/FIFO/callback e despertar na falha. O probe raw stdin, sem SDK, observa Qwen real processando antes de64/65 pings:32 pongs/32 rejeições e cancel/shutdown preservados, ou encerramento por sobrecarga sem despachar a fila. Ambas execuções sem output aceito e sem worker próprio/limpeza emergencial. Limite5s é critério do harness, não baseline. Regressoes nativas/SDK/modelos usam candidato novo; relatório anterior preservado.

A fila anterior já era limitada a64 itens; o gap era reader bloqueado e falta de reserva/bytes/rejeição limitada. Este incremento não prova writer sob peer que não lê, carga/hashing cancelável, todos os controles/IDs/conexões/tarefas/Laya, morte forçada/buffers/memória prolongada, main/UI/qualidade/retomada ou distribuição.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento e flags preservados.


## Carga local cancelável com posse imediata — 4.7 parcial

`local-model-load-cancellation-contract.md` negocia models.load-cancellation.v1 para carga admitida/rastreada pelo reader. Novo worker possui Child imediatamente após spawn, com Drop/kill/wait em falha/abort; saúde/status têm bytes/prazo absoluto e espera cooperativa. SDK conserva interrupção até ACK exato/terminal fechado, encaminha sinal sem serializá-lo e recusa prontidão tardia. Host visual encaminha sinal à carga; force aborta inicialização reasoning vigente sem finalizador antigo limpar outra.

Três novos testes Rust de saúde/child e reader ampliado, casos SDK/capacidade/ACK perdido e host, mais prova Qwen/ShowUI reais: filho criado com carga ainda em voo, abort, PID ausente, modelo não carregado, recarga/inferência na mesma conexão e tarefa não relacionada preservada. Force e shutdown durante carga também passam, sem limpeza emergencial. Polling e limite5s não são baseline; fixture sleep Unix não é inferência real nem Windows.

Carga já instalada antes do sinal pode continuar compartilhada até unload; não há rollback universal de conclusão concorrente. Espera individual ensureReady no chat ainda não recebe sinal do chamador; force já interrompe inicialização, mas coordenação de cancelamento/teardown individual na prontidão compartilhada continua pendente. Hashing/catálogo em background e I/O de sistema sem retorno, todas as filas/conexões/IDs/writer/morte forçada/buffers/recursos/lifecycle/main/UI/qualidade e distribuição mantêm critérios.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento/flags preservados.


## Prontidão compartilhada por chamador — 4.7 parcial

`shared-model-readiness-contract.md` liga sinal individual de ensureReady/initialize às três rotas de chat. Cada espera possui dono local, inclusive sem sinal, com limite32. Cancelamento de um preserva outros; último cancelamento aborta preparação e espera seu término, sem causa privada retida/refletida. Novo chamador aguarda uma preparação abortada encerrar antes de criar/aderir à próxima. Identidades/lifecycle impedem finalizador antigo ou cliente que ignora abort de promover prontidão incompatível.

Quatro regressões do gerenciador e três rotas de chat cobrem coalescência, independência, último dono/unabortable/fence, deadline fechado, capacidade e teardown. Smoke Electron/host de chat/escopo/EmbeddedModels/SDK/Rust/Qwen reais usa shell/registro inicial/intent de fixture, sem barreira de carga/resposta. Chat cancelado encerra enquanto outro initialize/worker continua e infere sem recarga; último chat espera worker encerrar antes de teardown, sem saída aceita. Não é UI React/preload/IPC da solicitação, bootstrap integral, entrega semântica ou pacote instalado.

Hashing/catálogo/syscalls, writer/conexões/IDs/morte forçada/descendentes, todas as filas/visão/Laya/tarefas/buffers/recursos/lifecycle e journal/main/UI/retomada/qualidade/distribuição mantêm critérios. Polling e limite5s não são baseline.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento e flags preservados, relatórios anteriores não renovados.


## Jobs de integridade com cancelamento e publicação vinculada — 4.7/10.1 parciais

`model-integrity-lifecycle-contract.md` registra verificação como job opaco cancelável, progresso por bytes conferidos, hash limitado/cancelável entre blocos e token vigente exigido para publicação/limpeza. Snapshot de identidade/metadados antes/depois e na publicação impede promover arquivo observado como substituído; cache installed invalida ao mudar o testemunho. Manifesto tem leitura limitada64KiB e não é removido por verificação cancelada/inválida. Supervisor/drop/shutdown fecham admissão/sinalizam jobs, com drain lógico2s e falha de confirmação explícita.

Quatro testes Rust adicionais cobrem leitura/cancel/bytes, coalescência/cache alterado, snapshot/token antigo/cancel/stopped sem apagar manifesto novo, supervisor e limite de manifesto. Probe lê ShowUI instalado até progresso positivo, cancela para partial e encerra sidecar enquanto confere bytes; manifesto SHA e metadata dos pesos preservados, sem download/inferência/carga solicitada. Não é rehash completo nesse probe nem inspeção OS de threads. Primeira prova mantida; final coletor do marcador de drain atravessa chunks de stderr.

Admissão raw model_load de integridade e todas as corridas de filesystem/ativação, HTTP/syscalls bloqueantes, filas/Laya/visão/tarefas/buffers/recursos/lifecycle/main/UI/qualidade e distribuição continuam pendentes. Snapshot não é lock/criptografia contínua nem prova de arquivo impossível de alterar.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento/flags preservados, evidência histórica não renovada.


## Gate de integridade na carga nativa — 4.7/10.1 parciais

`native-model-integrity-gate-contract.md` fecha o bypass atual de model_load: produtor exige SHA completo confirmado pelo catálogo, aguarda verificação com cancelamento e cria referência interna vinculada a modelo/diretório/snapshot. Runtime só carrega com essa referência; confere antes do spawn, na saúde e antes/depois de inferir, recusando alteração observada e parando worker. Referência não é input serializado nem lock/criptografia contínua.

Quatro testes Rust e prova de binário recusam ausência, hash alegado com bytes adulterados do tamanho esperado e symlink sem executar sentinela. Prova ampliada carrega/infere Qwen real em cópia de inode distinto, altera só a cópia, recusa inferência/reload e observa worker encerrado; SHA do original preservado. Regressão positiva usa Qwen/ShowUI reais. Primeira prova negativa/script preservados. Não prova corrida física durante inferência, UI/semântica ou pacote instalado.

Metadados podem ser restaurados por escritor privilegiado; imutabilidade/staging, races de FS/ativação, consumidor antigo/compatibilidade, todos os recursos/lifecycle/main/UI/qualidade e distribuição mantêm critérios.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento/flags preservados e históricos não renovados.

Publicação de download não concede o testemunho de carga: uma conferência fresca impede ligar digest antigo a snapshot trocado; cancel sem job não reinicia verificação. Esses casos pertencem ao incremento de integridade nativa acima, sem fechar10.1 ou promover prova anterior.


## Capacidade de integridade exigida pelo consumidor — 4.7/10.1 parciais

`verified-model-consumer-contract.md` fecha a passagem de carga/inferência/planejamento nativo no SDK novo para produtor que não anuncia models.verified-load.v1. A guarda comum no transporte público cobre APIs e RPC direto, inclusive planner externo com revisão local; recusa ocorre antes de fila/escrita. Diagnóstico/estados/cancelamento/unload/shutdown e provider textual independente permanecem acessíveis; pre-abort não reflete a causa privada.

Onze regressões e prova com binário nativo/hello filtrado confirmam dez recusas sem envio e limpeza/exit0. Hello filtrado é fixture explícita, não binário histórico. Primeira tentativa sem diretório de modelos falhou na limpeza de download; fonte/relatório preservados, harness corrigido com diretório temporário vazio e prova final aprovada. Regressão positiva Qwen/ShowUI reais passa com SDK atual, cancelamento/recarga/inferência/force/shutdown sem limpeza emergencial. Relatórios e hashes em `docs/evidence/complete-agent-architecture/verified-model-consumer/validation.json`.

Não autentica produtor nem protege consumidor antigo; matriz de versões distribuídas, imutabilidade/staging/ativação, todos os recursos/lifecycle/main/UI/journal/qualidade e alvos assinados/instalados mantêm critérios.18/55,37 abertas,124/63,10/40/13 e not-attested. Planejamento/flags e evidências históricas preservados.


## Verificação nativa do bundle de inferência — 4.7/10.1 parciais

`native-runtime-integrity-contract.md` exige manifesto/inventário/hashes de executável/bibliotecas/licença antes do spawn, com origem/alvo fixados, I/O cancelável e tetos. Snapshot do bundle confere antes do spawn/saúde/inferência/reuso e recusa alteração observada, encerrando worker. SDK exige models.verified-runtime.v1 além do gate de pesos; o pacote main ignora overrides de desenvolvimento para sidecar/llama/ONNX e usa recursos próprios.

Seis novos testes Rust, quatro casos SDK e quatro do seletor. Prova nativa de seis variantes usa cópias distintas: cinco negativas sem carga/sentinela; cópia válida infere Qwen real e recusa alteração de metadados de biblioteca, com worker recolhido e hashes originais preservados. Dois hellos filtrados são fixtures explícitas e recusam dez caminhos cada. Regressão Qwen/ShowUI carga/cancel/recarga/inferência/force/shutdown passa sem limpeza emergencial. Main/React/preload/catálogo normal/privado/shutdown reais passam no checkout, sem tarefa restaurada ativa/inferência nesse bootstrap. Evidências em `docs/evidence/complete-agent-architecture/native-runtime-integrity/validation.json`.

Consistência de manifesto não autentica binário; assinatura, bibliotecas efetivamente carregadas, ambiente/loader, imutabilidade e corridas de FS/ativação, ONNX/Laya, recursos/lifecycle/qualidade e alvos instalados permanecem.18/55,37 abertas,124/63,10/40/13 e not-attested. Planejamento/flags preservados; histórico não renovado.


## Finish não exige uma mutação nova — 5.3 parcial

`finish-proposal-contract.md` separa parse de proposta de conclusão da regra de expectativa distinta usada em operações. Justificativa pode repetir a citação; citação/justificativa e ausência de alvo/coordenadas continuam exigidas. Checagem da observação corrente e avaliação independente permanecem; proposta aceita não completa nem consome passo operacional. Dois testes e prova SDK/binário nativo com planner de fixture conferem a proposta corrente pendente e citação ausente recusada, cancelamento e exit0.

Diagnóstico público Qwen mostrou cópia do exemplo e decisões equivocadas antes do efeito. Baseline0/12; três variantes de prompt0/12 cada; thought-first produção0/12; compacto0/12 antes e3/12 após a correção de parser. Gate real opt-in continua reprovado21/24, sem execução de ações ou avaliação final; teste usa carregador local de teste, não prova os gates de integridade. Repetições determinísticas no mesmo worker não são rodadas independentes/holdout. Nenhuma variante de prompt/schema de produção foi promovida. Evidências em `docs/evidence/complete-agent-architecture/finish-proposal-contract/validation.json`.

18/55,37 abertas,124/63,10/40/13 e not-attested. Qualidade real, reconciliação inicial e demais tarefas continuam obrigatórias; planejamento/flags e provas históricas preservados.


## Deadline visual inclui a descoberta — 4.4–4.6 parciais

`visual-call-deadline-contract.md` aplica um prazo monotônico único da entrada de assessWithProviderVision à preparação, descoberta/cache/probes e avaliação/retry. Sinal interno fechado combina deadline/caller abort e acompanha ambos RPCs; guardas de relógio bloqueiam envio/aceitação tardios, inclusive callback ainda não executado. Piso nativo1s não estende o sinal global; cleanup remove timer/listener. Produtor sem cancelamento negociado é recusado antes de sondas/frame. Deadline não é preempção/limpeza física universal; reconciliação do controle mantém seus limites.

21 casos SDK para três providers e seis novos de runtime para respostas obsoletas. Prova SDK/binário/adaptador Ollama HTTP reais com servidor fixture: descoberta vencida não envia frame; avaliação usa o saldo após três provas; HTTP encerrado após drain/ping, sucesso posterior/caller abort/shutdown preservados. Primeira prova mantida; final cobre custo síncrono e espera limitada do harness. Não é provider multimodal/HTTPS externo real, UI ou baseline de desempenho. Evidências em `docs/evidence/complete-agent-architecture/visual-call-deadline/validation.json`.

18/55,37 abertas,124/63,10/40/13 e not-attested. Revisão integral4.4–4.6, qualidade9.4–9.6, recursos/lifecycle/retomada e alvos assinados/instalados permanecem; native/Rust, planejamento/flags e prompts preservados. Evidências históricas não renovadas.


## Wire visual dos três adaptadores — 4.4–4.6 parciais

`visual-provider-wire-contract.md` separa Request preparado/sender compartilhado e factories/extração visual, preservando endpoints oficiais/credenciais/limites/cancelamento.33 variantes HTTP (11 por provider) recebem contexto, schema, headers e ordem before/after, recusam auth/capacidade/redirect/JSON inválido/excesso/timeout/cancelamento/truncamento. Três pré-cancelamentos não conectam;21 respostas não textuais/vazias/ausentes não viram texto válido/transiente. São três novos testes Rust com variantes internas.

Quatro casos novos de runtime estendem saída multimodal malformada/reparação limitada/frame original a Anthropic/Gemini com modelos/sidecar de fixture. O teste de wire verifica o destino oficial e reescreve somente o Request privado nos testes para loopback; não é novo override de produção nem chamada HTTPS real. Probe SDK/binário/Ollama HTTP de deadline e roundtrip foram repetidos no binário novo. Evidências em `docs/evidence/complete-agent-architecture/visual-provider-wire/validation.json`.

Não comprova o bootstrap completo dos provedores fixos por RPC/TLS real, capacidade semântica de imagem, UI/retomada ou distribuição.4.4–4.6 conservam revisão/encadeamento pendentes e9.5 seu aceite com provider real.18/55,37 abertas,124/63,10/40/13 e not-attested; planejamento/flags/modelos/prompts e históricos preservados.


## Fechamento dos adaptadores4.4–4.6

`fixed-visual-native-rpc-contract.md` reúne a revisão por critério, testes nativos de descoberta/consentimento/credenciais/correlação/retry/saída parcial e provas SDK/serviço JSONL real para Anthropic/Gemini com destino/chave de teste. Corrige falhas de descoberta antes confundidas com incapacidade: auth/timeout agora falham sem cache negativo. O probe release/Ollama é repetido no candidato atual. Relatórios em `docs/evidence/complete-agent-architecture/fixed-visual-native-rpc/validation.json` distinguem executável de teste e release. Não há TLS/API/modelo cloud real;9.5 permanece aberta.

4.4–4.6 concluídas no escopo de adaptador/contrato;21/55,34 abertas,124 cenários/63 origens,12 implementadas/38 parciais/13 sem prova. Aceite not-attested. Os registros anteriores de18/55 e4.4–4.6 parciais são históricos. Permanecem qualidade semântica reprovada, recursos/lifecycle/main/UI/recuperação e gates instalados por alvo. Nenhuma publicação/commit ou revisão estrutural de planejamento foi aplicada.


## Admissão visual no host — 4.7 parcial

`visual-host-admission-contract.md` limita quatro chamadas em preparação/inferência e valida imagem/prompt antes de metadata/load, com oito regressões de saturação, abort, erro, liberação/readmissão e posse de outra tarefa. A vaga em voo aguarda reconciliação SDK; limites são defesa de retenção, não RSS/performance. Prova real de cancelamento Qwen/ShowUI é repetida com JS recompilado e registrada separadamente em `docs/evidence/complete-agent-architecture/visual-host-admission/validation.json`. Sem fechamento de4.7: continuam todos os critérios de recursos/lifecycle/buffers/sessão prolongada.21/55,34 abertas,12/38/13 e not-attested; planejamento/modelos/prompts/flags preservados.


## Invalidação imediata de residência pelo registry — 4.7 parcial

`panel-registry-invalidation-contract.md` liga mutações do registry à poda imediata de donos, incluindo sender context/partition/status; último dono libera a assinatura e publica false sem exigir nova mensagem. Fechamento reversível/veto e outra janela privada conservam residência; reativação exige novo open. Nove casos novos delimitam mutações/assinatura/observadores; smoke Electron com Qwen real ampliado registra seus resultados em `docs/evidence/complete-agent-architecture/panel-registry-invalidation/validation.json`. Não fecha4.7 nem prova Laya ONNX/RSS/lifecycle integral.21/55,34 abertas,12/38/13,not-attested; históricos e planejamento pendente preservados.


## Encerramento dos grupos de workers — 4.7 parcial

`worker-process-groups-contract.md` substitui Child direto por posse de grupo Unix, observa saída sem recolher/liberar PID antes da limpeza, conserva status terminal e evita sinalização após reaper externo. O caso macOS zombie exige inspeção limitada independente antes de aceitar EPERM; falhas preservam slot e retornam erro em unload/substituição. Seis casos de processos reais de fixture e probe Qwen/ShowUI com morte forçada/recarga/cancelamento/shutdown delimitam as provas em `docs/evidence/complete-agent-architecture/worker-process-groups/validation.json`. Não é Job Objects Windows, teste nativo Linux, contenção de descendentes escapados ou morte abrupta do sidecar.4.7 segue aberta;21/55,34 abertas,12/38/13 e not-attested. Históricos e planejamento pendente preservados.


## Receptor AX de texto vinculado — 3.4 parcial

`ax-text-focus-contract.md` remove o fallback genérico de foco após clique AX e conserva backend/documento/cliente nas guardas de seleção, Backspace, inserção e Enter. A mudança de valor produzida pela própria mutação não invalida a identidade; perda de foco/documento impede novas mutações sem escolher outro receptor. Dez regressões e seis casos Chromium de texto/desvio/efeito parcial delimitam a prova em `docs/evidence/complete-agent-architecture/ax-text-focus/validation.json`. Não é atomicidade com Input.dispatch nem fechamento de todos os adaptadores3.4.21/55,34 abertas,12/38/13 e not-attested; históricos e planejamento pendente preservados.


## Leitura semântica curta — 9.4 reprovada

`local-evidence-classification-contract.md` registra48 chamadas Qwen reais pelo SDK/carga íntegra de produção, em oito casos públicos congelados e dois formatos. Texto livre9/24 corretas com15 falso available;JSON6/24 corretas,zero falso available mas incerteza predominante sem entregar. Três repetições determinísticas no mesmo worker não são rodadas independentes/holdout. quoteGrounded é apenas substring. Execução e shutdown normais não aprovam qualityGatePassed=false. Relatório em `docs/evidence/complete-agent-architecture/local-evidence-classification/validation.json`. Não promover classificador nem alterar modelo/critério por esse resultado.21/55,34 abertas,12/38/13,not-attested; nenhum checkbox ou código de produção alterado.


## Template/política/formato local — 9.4 reprovada

`local-authority-template-contract.md` registra template real com delimitadores corretos e24 comparações de política/formato sem melhora que justifique alterar produção. O gate opt-in falha;475 testes Rust padrão passam com5 ignorados. Outras16 chamadas SDK com YES/NO/UNKNOWN e boolean JSON também falham (1/8 e3/8 classificações corretas;5 falso available no booleano). Não remover guardas, alterar modelo ou aprovar qualidade por JSON/quote lexical. Evidências e proposta de benchmark de1.5B pendente em `docs/evidence/complete-agent-architecture/local-authority-template/validation.json`.21/55,34 abertas,12/38/13,not-attested; produção e planejamento pendente preservados.


## Press vinculado ao último movimento/escopo — 3.4 parcial

`pointer-press-scope-contract.md` leva a guarda até o movimento final de HumanInteraction, captura um único cliente para eventos e recusa ID sem verificador. Coordenadas com BrowserManager usam lease privada; desvio/restauração de contexto incrementa revisão e não revive lease antiga. Treze regressões e quatro injeções Chromium de cobertura/clone/documento/perfil exigem movimentos sem press. Relatórios em `docs/evidence/complete-agent-architecture/pointer-press-scope/validation.json`. Não prova layout original/atomicidade/hover ou todos os adaptadores3.4.21/55,34 abertas,12/38/13 e not-attested; benchmark-modelo e planejamento pendentes preservados.


### Status de ação e diagnóstico minimizados — 2.6/8.4 parciais

`action-status-minimization-contract.md` documenta snapshots/history com tipo fechado em vez do comando completo, lastAction sem valores, rejeição de comando desconhecido antes de input e consoles/progresso de modelo com falhas fechadas.21 casos novos;150 testes focados e prova nativa Electron/IPC/CDP de quatro casos,23 publicações e valores sintéticos entregues aos controles sem presença no status/console. O relatório próprio registra a regressão completa e hashes; evidência anterior permanece histórica. Não fecha todas as fronteiras, trilha integrada, prompts/logs/artefatos, qualidade, recursos/lifecycle, recuperação/UI ou distribuição. Nenhuma tarefa promovida;21/55,34 abertas,12/38/13 e aceite not-attested. Planejamento/modelo/flag de fechamento permanecem inalterados.


### Escopo de teclado antes do keyDown - 3.4 parcial

`keyboard-press-scope-contract.md` documenta cliente capturado para keyDown/keyUp e guarda tardia de documento/foco/actionability para comandos observados, incluindo Enter e perfil A-B-A durante consulta de foco.23 casos novos; prova nativa de16 casos por candidato fonte/compilado, controles positivos e14 negativos sem input/submissao indevidos. O relatorio proprio preserva dois erros de leitura de contadores no harness e execucao intermediaria; checks historicos nao renovados. Nao prova atomicidade CDP,intervencao/semantica completa de teclado,qualidade/UI/performance ou instalacao. Nenhuma tarefa promovida;21/55,34 abertas,12/38/13,not-attested. Planejamento/modelos/flag de fechamento inalterados.


### Selecao vinculada ao alvo/documento - 3.4 parcial

`select-target-scope-contract.md` documenta selecao no no original observado com checagem de foco/actionability junto ao setter, e avaliacao isolada admitida por lease privada sem reconnect/replay.21 casos novos;14 nativos por execucao fonte/compilada:3 positivos root/shadow/iframe,11 negativos sem mudar original/decoy ou emitir change. Escopo/documento invalido impede ate Runtime de mutacao. true operacional nao comprova efeito/entrega. Selecao manual sem ID,atomicidade host/CDP,adaptadores/intervencao e qualidade/UI/recursos/instalacao permanecem limitados. Nenhuma tarefa promovida;21/55,34 abertas,12/38/13,not-attested;planejamento/modelos/flags intactos.


### Texto observado conserva receptor ate Enter - 3.4 parcial

`observed-text-focus-contract.md` vincula ID/observacao/ponto/documento ao foco,preparacao,apagamento,escrita e submit;selecao de faixa confere o receptor na mesma expressao isolada,sem fallback.13 casos novos;26 nativos por execucao fonte/compilada:8 positivos root/shadow/frame/contenteditable,16 negativos e2 fronteiras de selecao/apagamento. Decoy intacto e nenhum Enter indevido;efeitos parciais proprios permanecem explicitos. Fixtures corrigidos declaram o contrato real em vez de bypass. Consulta/Input nao atomicos,demais adaptadores/intervencao,privacidade/qualidade/UI/recursos/distribuicao permanecem abertos. Nenhuma tarefa promovida;21/55,34 abertas,12/38/13,not-attested. Planejamento/modelos/flags intactos.


### Estrutura rica pelo grafo e primeira observacao Rust - 3.1 concluida

`rich-document-graph-contract.md` e `rich-observation-closure-review.md` conferem todos os criterios de3.1:raiz/shadow/frame acessiveis,fora do viewport,regioes/blocos/controles/AX/layout,foco profundo,SPA,semantica fraca com confianca/fontes,perfil/aba reais e DOM-first.15 casos nativos por modo;runBrowserTask/SDK/Rust aceitam primeira estrutura sanitizada e janela consistente,com cancelamento controlado antes do planejamento e zero raciocinio/screenshot. Registry/duas particoes reais provam retarget;scope alterado durante AX recusa. Limites globais/inacessibilidade/transform sao declarados,sem inventar completude. Dois testes novos recusam captura desativada/aba errada. Relatorio proprio vincula hashes e checks. Nao fecha3.2-3.4,5/9,chat/UI/performance/instalacao;origem7.4 segue parcial por equivalencia/qualidade holdout mais amplas.22/55 concluidas,33 abertas,124cenarios/63origens,12/38/13 e not-attested. Somente checkbox3.1 e nota de progresso mudaram no planejamento;rewrite pendente/modelos/flags/commit/publicacao intactos.


### Excertos estruturais contextuais apos redacao - 3.2 parcial

`contextual-structure-excerpts-contract.md` documenta linhas de tabela preservadas e selecao lexical sanitizada antes do corte600bytes. Cabecalho/linha tardia cabem no budget;limites e consultas sem correspondencia nao viram prova de ausencia.17 casos novos e2 fluxos existentes de proximo requisito aceito agora verificam texto estrutural adicional sem nova mutacao/intervencao/objetivo. Native source/compiled17 casos incluem linha tardia no proprio packet aceito por runtime/SDK/Rust,antes de cancelar sem planejamento. Sem lookup novo por referencia nem retencao integral de objetivo nos prompts;3.2 permanece aberta,22/55,33 abertas,124cenarios/63origens,12/38/13,not-attested. Planejamento/modelos/flags/commit/publicacao intactos.


### Objetivo integral no prompt de acao - 3.2 parcial

`planner-objective-context-contract.md` substitui o recorte de1400 bytes do objetivo no prompt de acao por texto integral dentro do budget efetivo. Contexto obrigatorio impossivel suspende antes de inferencia/proposta, preservando objetivo/revisao/orcamento; reserva nativa e strings JSON completas mantidas. Sinais/resultados recentes precedem diagnostico longo. Quatro testes novos, reparo reconstruido com reserva previa sem corte bruto, e SDK/release/loopback real com provider sintetico; nenhum executor de browser ou gate semantico real. Limites de tokens/schema, outros avaliadores/reparos, lookup e captura continuam pendentes. Nenhuma tarefa/origem promovida:22/55,33 abertas,124cenarios/63origens,12/38/13,not-attested. Planejamento e comparacao de modelos continuam pendentes de decisao;sem commit/publicacao.


### Consulta estrutural por referencia aceita - 3.2 parcial

`structure-reference-read-contract.md` registra read tipado em next_requirement/SDK/Core/Rust, capacidade negociada e recibo correlacionado. Hashes/indices em WeakMap, nunca texto retido; captura nova sanitizada e vinculos de perfil/aba/revisao/escopo/documento/epoca/fragmento precedem corte UTF16/600bytes. Referencia antiga nao vira seletor/alvo; dado indisponivel nao prova ausencia. Ranking considera tipo/texto. Native fonte/compilado com Chromium/runtime/SDK/Rust reais e planner/assessor de fixture: espera interna, pedido aceito, intervalo ou indisponibilidade por scope-restored/mutacao, ACK e cancelamento antes de entrega;sem input/screenshot/qualidade real. 3.2 aberta para alem dos tetos e outros contextos;22/55,33 abertas,124cenarios/63origens,12/38/13,not-attested. Preservados planejamento/modelos/flags/criterios;sem commit/publicacao.


### Campo estrutural ampliado e AX limitado - 3.2 parcial

`expanded-structure-read-contract.md` registra hint derivado do WeakMap para ampliar somente o campo solicitado,com prefixo conhecido fora da borda redigida e captura nova no mesmo documento/epoca. maxReadChars8000..2000000;source_partial negociado,sem EOF inventado. Redacao de prefixos privados curtos em campo parcial e retencao na view;AX sem childIds/dados sem consumidor e travessia sem expandir caixas inline. Fixture grande que excedia prazo passa sem reducao;native fonte/compilado8 variantes incluem shadow/frame,fonte parcial/limite9k e trecho alem480k. Modelos/avaliadores sinteticos,espera interna e ACK antes de cancelar;sem entrega real/input/screenshot. 3.2 aberta para demais contextos/citacoes e matriz;2.6/3.3/4.7 mantem criterios globais.22/55,33 abertas,124cenarios/63origens,12/38/13,not-attested;planejamento/modelos/flags/commit/publicacao preservados.

Correção de proveniência AX: passes iniciais sem enable não provam AX ativo. O smoke passa a exigir árvore não vazia; inicialização lazy e regressão de escopo foram conferidas em fonte. CDP em voo pode exceder o prazo entre chamadas (diagnóstico ~4,4s); domínio compartilhado permanece habilitado até desconexão. Não fecha3.3/4.7 nem transforma diagnóstico em benchmark. Provas finais próprias exigidas para fonte/compilado; históricos preservados.


### Objetivo integral e trecho solicitado no contexto de verificação — 3.2 parcial

`verification-context-contract.md` remove cortes de1000/2000 no objetivo dos pedidos de efeito/conclusão/impacto recuperado/triagem/classificação,conserva orientação integral e prioriza a leitura aceita de até600bytes no resumo1600. Escaping pode reduzir texto com read_text_partial explícito;recibo original preservado. Fixtures de runtime cobrem local/externo/triagem/orientação,e fonte/compilado nativos conferem objetivo e builder sobre pacote aceito;sem qualidade/inferência adicional/entrega/citação nova. Limites de modelo/tokenização continuam próprios,Laya consultivo;3.2/5 e demais gates abertos.22/55,33 abertas,124cenários/63origens,12/38/13,not-attested;planejamento/modelos/flags/commit/publicação preservados.


### Citação da leitura estrutural atual — 3.2/5 parciais

`structural-citation-contract.md` negocia agent.structure-quote.v1 e liga apenas texto contíguo de leitura admitida ao finish/avaliação Rust. Host exige fonte efetivamente fornecida no resumo e releitura de documento/grafo/época/revisão de escopo;metadados,omissões,referências antigas e união de fontes não justificam citação. Avaliação de entrega permanece independente;recuperação operacional não usa a ampliação nesta etapa. Fixtures não atestam modelo/answer quality;conferir relatório próprio antes de atribuir cobertura.3.2/5 e demais gates mantêm critérios;22/55,33 abertas,124cenários/63origens,12/38/13,not-attested. Planejamento/modelos/flags/commit/publicação preservados.


### Planejamento aprovado e contexto de efeitos aceitos — 3.2/5 parciais

`accepted-effect-context-contract.md` registra aprovação explícita/aplicação exata dos três artefatos,sem alterar55 descrições/checkboxes nem124/63. Incrementos posteriores à revisão seguem seus contratos próprios. O histórico consultivo preserva atéquatro resultados após ACK Rust,com expectativa sanitizada integral,execução/efeito/impacto/gerações e contagem de omissões;novo objetivo limpa,duplicata/revisão antiga não revive,retomada declara histórico não restaurado. Não acrescenta evidência atual,quote,alvo ou autorização;fixtures não atestam qualidade/retomada/UI.3.2/5 e demais gates mantêm critérios;22/55,33 abertas,12/38/13,not-attested. Planejamento aplicado por aprovação;modelos/flags/commit/publicação preservados.


### Projeção contextual de verificação com cobertura própria — 3.2 parcial

`verifier-projection-contract.md` substitui prefixo silencioso2400 por seleção2400bytes UTF8 com query de expectativa/objetivo ou quote/objetivo. summaryCoverage separa contagens/limites/omissões de texto/campos/nome/valor/URL/título da captura original,sem reescrever content. Quotes gerais precisam ocorrer na fonte e na projeção fornecida;query não inventa texto nem autoriza ação. Fixtures/runtime/native delimitam a prova própria,sem qualidade/answer synthesis ou fechamento automático de3.2.22/55,33 abertas,124/63,12/38/13,not-attested;planejamento aprovado/modelos/flags/commit/publicação preservados.


### Contexto local real — 3.2/9.4 reprovadas no recorte

`local-context-holdout-contract.md` registra corpus novo congelado3páginas×3execuções reais Qwen/CDP/runtime/SDK/Rust.9/9reprovadas,45tentativas inválidas antes de conclusão,zero avaliação/leituras adicionais/despacho/falso sucesso;fonte parcial não passa por mera suspensão. Repetição do mesmo corpus verifica código1 do gate,sem virar holdout novo. Probe cfgtest público9/9reprovado revela select sem alvo e ajuda com fonte já disponível;não prova cada proposta do browser nem muda produto.3.2/9.4 continuam abertas;22/55,33 abertas,124/63,12/38/13,not-attested. Planejamento/modelos/flags/critério/commit/publicação preservados.


### Formas locais e alvo DOM textual — 3.4 parcial

`local-action-shapes-contract.md` registra união fechada só no planejador local e ID DOM obrigatório para type/select na fila/SDK/host,sem modificar APIs manuais ou transformar coordenadas ignoradas em foco implícito.126checagens independentes de schema e testes/native têm escopo próprio. O probe instalado confirma forma/referências,mas não qualidade;regressão conhecida9/9falhou sem despacho/falso sucesso. A gramática não resolve intenção/entrega ou autorização.3.2/3.4/9.4 permanecem abertas;22/55,33 abertas,124/63,12/38/13,not-attested. Planejamento aprovado/modelos/flags/critério/commit/publicação preservados.


### Sequência de entrada vinculada à sessão — 3.4 parcial

`input-session-scope-contract.md` fecha o retarget do proxy CDP entre eventos de uma sequência:captura WebContents/attach/documento antes de input e recusa resposta/eventos restantes obsoletos,sem replay. HumanInteraction e CdpInputDispatcher preservam o mesmo transporte;guards de alvo/foco/escopo/autorização seguem independentes. Native17casos/testes de protocolo têm fronteiras explícitas;efeito já despachado continua possivelmente aplicado e exige reconciliação.3.4 e qualidade/lifecycle permanecem abertas;22/55,33abertas,124/63,12/38/13,not-attested. Modelos/flags/planejamento/critério/commit/publicação preservados.


### Identidade do hit por coordenadas — 3.4 parcial

`pointer-hit-target-contract.md` liga ponto original a backend/frame/quad privados antes do movimento e exige o mesmo hit antes do press,sem snap/fallback/replay. Native7casos preservam botão/canvas/Shadow DOM/iframe acessível e recusam clone/cobertura/deslocamento no mouseover. Não prova pixels do screenshot até admissão nem semântica/foco do mesmo nó ou todos os frames;3.4 segue aberta.22/55,33abertas,124/63,12/38/13,not-attested;planejamento/modelos/flags/critério/commit/publicação preservados.


### Hit na coordenada fracionária original — 3.4 parcial

`exact-pointer-hit-contract.md` substitui floor/getNodeForLocation por resolução do ponto original no AgentWorld,backend/quad correlacionados,grupo remoto transitório e fence de documento após liberação. Native11casos incluem bordas fracionárias com decoy em raiz/Shadow DOM/iframe e clone no mouseover. Screenshot→admissão,pixels/foco do mesmo nó e demais critérios continuam abertos;3.4 parcial,22/55,33abertas,124/63,12/38/13,not-attested. Planejamento/modelos/flags/critério/commit/publicação preservados.


### Enquadramento do planejador — diagnóstico local real reprovado

`planner-delivery-framing-contract.md` registra45propostas públicas reais em5versões de prompt,preservando modelo/gramática/critério:0suportadas,0comandos. Casos já vistos são desenvolvimento;ablação mínima não substitui contexto de produção. Novo achado5.3:primeira observação não aciona shouldReconcileGoal antes do planner;correção ainda necessária. Só cfgtest/diagnóstico/documentação mudam.22/55,33abertas,124/63,12/38/13,not-attested;planejamento/modelos/flags/critério/commit/publicação preservados.


### Primeira observação e revisão do objetivo — 5.3 parcial

`initial-goal-reconciliation-contract.md` aciona avaliação independente na primeira observação normal e na nova revisão mesmo sem mudança da página,antes do planner;recuperação operacional mantém sua avaliação própria. Três respostas obsoletas consecutivas pedem suspensão Rust sem reset/ajuda. Fixtures iniciais pendentes têm escopo explícito;dez casos novos e seis nativos distinguem integração de qualidade. Regressão Qwen conhecida ainda rejeita as respostas iniciais e não prova entrega.5.3/3.2/9.4 abertas;22/55,33abertas,124/63,12/38/13,not-attested;planejamento/modelos/flags/critério/commit/publicação preservados.


### Formas locais de avaliação — 5.3 parcial

`local-completion-shapes-contract.md` mantém o schema externo plano e usa união status-first apenas no raciocínio local,com flags/requisito correlacionados e citações finitas do contexto fornecido. Vinte testes e integração nativa têm escopo próprio;gramática não prova fonte/confiança. Qwen real9/9reprova,com confidence100 ou saída truncada entre os motivos;zero despacho/falso sucesso.5.3/3.2/9.4 abertas,22/55,33abertas,124/63,12/38/13,not-attested;planejamento/modelos/contexto/flags/critério/commit/publicação preservados.


## Aprendizado após entrega recuperada — 7.2 parcial

`recovered-experience-learning-contract.md`: o commit/readback de entrega normal recuperada alimenta L2 com proveniência e representação sanitizada. INSERT condicionado por perfil/digest do recibo permite retry nativo sem duplicata; falha de memória não reverte entrega e retry exato pode tentar novamente. Sem outbox entre journal/memória: crash antes de gravar pode perder episódio. Testes/harness em `docs/evidence/complete-agent-architecture/recovered-experience-learning/`; modelos/avaliações/renderer são fixtures no probe de protocolo. Não renova qualidade real nem fecha7.2.22/55,33abertas;124/63;12/38/13;not-attested.


## Fechamento7.2 — experiências transferidas como hipóteses

`experience-transfer-closure-review.md` mapeia todos os critérios de7.2. O resumo retém os seis resultados recentes em ordem e a resolução/proveniência tardia. Probe real SDK/Rust/HTTP/SQLite/restart registra humano/desconhecido, não grava antes da entrega e recupera hipótese em outra origem; deny e consentimento atuais continuam obrigatórios, efeito ausente e citação antiga não concluem a nova tarefa e não ensinam sucesso. Planner/avaliações/execução/renderer são fixtures; runtime humano é regressão unitária, não E2E do produto/modelo.7.2 e origem7.6 concluídas;origem7.5 parcial por escopo compartilhado de persistência.23/55,32abertas;124/63;13/37/13;not-attested. Sem promoção de9.3–9.5 ou demais gates.


## Conteúdo visual limitado por bytes UTF-8 — 3.3/4.7 parcial

`visual-content-budget-contract.md`: efeito confere prompt completo/par base64 antes de cada envio e reparo; entrega confere bytes do mesmo prompt enviado. Cinco regressões de runtime incluem multibyte excedente, controles ASCII válidos e reparo além do limite; mutação controlada detecta retorno das guardas anteriores. Guardas SDK/Rust e reservas de envelope continuam distintas. Não renova qualidade semântica nem fecha3.3/4.7.23/55,32abertas;124/63;13/37/13;not-attested.


## Linhagem de grounding até beforePress — 3.4/7.1 parcial

`grounding-scope-lineage-contract.md`: revisão monotônica capturada antes do grounding e verificada na captura/modelo/autorização/despacho. O comando derivado leva proveniência de escopo até ActionAgent/beforePress, além das leases privadas existentes. Desvio A→B→A descarta coordenadas sem input/model failure; sem testemunho não há inferência visual. Testes/runtime e ponteiro nativo em `docs/evidence/complete-agent-architecture/grounding-scope-lineage/`. Não cobre mudança de pixels/clone entre screenshot e admissão nem atomicidade CDP;3.4/7.1 continuam abertas.23/55,32abertas;124/63;13/37/13;not-attested.


## Fechamento7.3 — journal operacional e fronteiras de escrita

`operational-journal-closure-review.md` confere versão/perfil/estágio/revisão/expectativa/ledger/orçamentos, migração/backup/rollback, interrupção/corrupção, retenção/exclusão e minimização.491Rust atuais, sete probes nativos SDK/Rust/SQLite/Python e seis falhas em runtime/CDP reexecutados. O antigo goal interceptava a reconciliação inicial: script/log preservados; agora initial-goal e goal pós-operação são distintos, com0/1ações e suspensão sem replay/sucesso indevido.7.3 concluída;origens compartilhadas7.4/8.3 permanecem parciais. Reentrada7.5, privacidade integral, UI/E2E/modelos/distribuição/desempenho não promovidos.24/55,31abertas;124/63;13/37/13;not-attested.


## Identidade dos nós do screenshot à admissão — 3.4 parcial

`grounding-node-graph-contract.md`: pares opacos identidade/pai coletados em contexto isolado da lease de documento; só digest é retido no host. Runtime leva a referência privada até ActionAgent, validada antes/depois de admitir o hit; clone/reparent no mesmo documento descarta coordenadas sem fallback. A árvore é aposentada após vínculo do ponteiro e no finally, sem lease em histórico duradouro.26 novos testes e21 casos nativos; modelos/UI não entram no harness de ponteiro. Árvore igual não prova geometria/pixels/handlers, atomicidade ou todos os frames;3.4/4.7/7.1 continuam abertas.24/55,31abertas;124/63;13/37/13;not-attested.

No mesmo incremento, a fachada real de chat passou a encaminhar revisão viva e captura/validação/liberação da árvore; teste do handler preserva receptor/objeto. Não é E2E de UI/modelo real.

A aposentadoria da árvore é reconferida depois de leitura assíncrona: prova tardia idêntica não volta a validar a lease.


## Receptor de clique por coordenadas elegível — 3.4 parcial

`pointer-receiver-actionability-contract.md`: hit exato isolado verifica enabled/visibility e ancestrais/Shadow/frames antes de admitir e antes de pressionar, sem ler texto/valores/readOnly ou usar métodos Window da página. Mantém readonly clicável e exceção nativa de legend/fieldset.18 testes novos e36 casos nativos (15 novos) incluem alterações no mouseover e estilo falsificado. Não prova qual era o alvo original do screenshot quando estilo/layout altera o receptor antes da admissão; pixels/handlers/frames não comprovados e atomicidade seguem abertos.24/55,31abertas;124/63;13/37/13;not-attested.


## Geometria da fonte de grounding — 3.4 parcial

`grounding-layout-contract.md`: digest privado agora inclui retângulos numéricos dos elementos e dimensões/scroll do documento acessível. Mudança de layout invalida coordenadas antes de admitir o hit, sem retargeting. Nove testes novos e cinco variantes físicas adicionais conferem troca de posição raiz/Shadow/frame, contêiner e admissão. Não prova pixels/handlers/CSS sem alteração geométrica/atomicidade ou recursos.3.4 continua aberta;24/55,31abertas;124/63;13/37/13;not-attested.


## Dependência humana antes da admissão — 7.4/7.5 parcial

`recovery-input-admission-contract.md`: catálogo needs_user_input impede claim, observação e modelo no runtime direto, além do IPC. Dependência do recibo/contexto usa causa tipada e retirada apenas da tentativa exata. Oito novos testes, sete estágios, e probe SDK/Rust/SQLite com reinício conferem zero RPC/leitura/modelo/ação e journal/backup intactos. Formulário/contrato de reentrada continuam pendentes; nenhum flag é apagado, orçamento reiniciado ou efeito incerto repetido.24/55,31abertas;124/63;13/37/13;not-attested.


## Referências restauradas somente na sessão Rust — 7.4/7.5 parcial

`recovery-input-reference-contract.md`: admissão privada opcional restaura apenas slots [redacted] por referências opacas, preservando texto público/revisão/orçamentos/histórico. Core valida template original, sidecar exige observação/efeito/objetivo e commit/readback; nova informação removida não é dispensada. Journal/backup sem referências; crash exige input novamente. Sete testes Rust e probe RPC/SQLite; SDK/host/registro volátil/UI ainda pendentes, sem capability anunciada/botão liberado.24/55,31abertas;124/63;13/37/13;not-attested.


## SDK de referências restauradas — 7.4/7.5 parcial

`recovery-input-sdk-contract.md`: capability negociada, restauração comparada ao objetivo exato, entrada copiada antes de I/O e recibos/retirada vinculados à mesma restauração.24 testes TS novos; probe SDK/Rust/SQLite com cancelamento antes de claim, observação fresca, pending/finalização, retirada e restart. Avaliação/minimização são fixtures; registro privado/host/runtime/formulário continuam pendentes. Capability não libera UI.24/55,31abertas;124/63;13/37/13;not-attested.


## Registro privado e runtime de reentrada — 7.4/7.5 parcial

`recovery-input-host-contract.md`: lease opaca ligada ao registro/objeto físico/origem/CAS/orçamentos, slots de valores explícitos e instrução completa com normalização limitada das aspas legadas. Runtime obtém referências vivas, revalida revogação/origem e aposenta a lease; não interpreta catálogo redigido como novo dado.43 testes novos e quatro cenários Electron/SDK/Rust/SQLite com avaliador/stop de fixture, sem despacho/modelos/chat/UI. Falta integrar chat/IPC/preload/formulário e matriz completa.24/55,31abertas;124/63;13/37/13;not-attested.


## Chat/IPC/preload e formulário de reentrada — 7.4/7.5/8.3 parcial

`recovery-input-chat-contract.md`: canal separado com seleção CAS/destino conferidos, capacidades negociadas, valores só no registro privado e descarte das cópias de trânsito. Formulário mascarado/multilinha fora do estado React, origem explícita e limpeza em envio/falha/cancelamento/busy/perfil/fonte.26 testes novos e oito cenários React/preload/Profile IPC reais com catálogo/inspector/controlador de fixture; imagem de fixture conferida. Falta E2E completo com main/runtime/Rust/modelos/lifecycle/entrega e dados fora dos slots do objetivo.24/55,31abertas;124/63;13/37/13;not-attested.


## Reentrada renderizada até Rust/SQLite — 7.4/7.5/8.3/9.3 parcial

`recovery-reentry-integration-contract.md`: formulário real dentro do ChatPanel de fonte, preload/Profile IPC, lease física, main/chat/runtime, DOM/CDP e Rust/SQLite combinados. Cancelamento não admite; confirmação limpa campos, preserva orçamento já consumido e publica suspensão visível sem conclusão; destruição do WebContents limpa registro privado e restart exige input novamente. Avaliador/readiness/parada antes de planejamento, shell de montagem/listeners e catálogo terminal vazio são fixtures. Fonte/binário/bundle congelados, imagem conferida. Sem inferência/ação/entrega real, App completo instalado ou matriz integral de lifecycle; critérios continuam abertos.24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-reentry-integration/validation.json.


## Lifecycle integrado e desbloqueio após perda da aba — 7.4/7.5/8.3/9.3 parcial

`recovery-reentry-lifecycle-contract.md`: quatro variantes renderizadas até main/runtime/Rust/SQLite: pending/suspensão, navegação, destruição da aba e reload do shell durante avaliação. Resposta tardia complete não chega a avaliação/commit Rust, planejamento ou ação; tentativa exata retirada, orçamento/dado removido preservados no restart. A destruição reproduziu shell permanentemente ocupado: main agora preserva owner original somente para limpeza, conferindo perfil/partition/revisão/lifecycle; publicação para owner alterado é rejeitada. Cinco testes novos e prova física da correção; modelos/assessor/parada/shell seguem fixtures. Matriz integral e gates reais permanecem obrigatórios;24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-reentry-lifecycle/validation.json.


## Cobertura de dados restaurados e estratégia preservada — 7.4/7.5 parcial

`recovery-input-coverage-contract.md`: regressões demonstraram que restaurar objetivo podia apagar dependência de outra estratégia e descartá-la. A projeção registra cobertura calculada das referências vivas antes da redação, mantém flags próprios e recusa campos não cobertos antes de claim; igualdade de textos redigidos não prova mesmo dado. Core mantém falta adicional separada; estratégia pública independente é preservada, legado ambíguo não é inventado. Seis testes Rust novos,504 aprovados/8ignorados; quatro probes SDK/Rust/SQLite e quatro regressões renderizadas reais no novo binário, com referências de fixture no probe SDK e avaliador/parada/shell de fixture no Electron. Reentrada completa dos demais campos continua necessária, com todos os gates.24/55,31abertas;124/63;13/37/13;not-attested. Evidência em docs/evidence/complete-agent-architecture/recovery-input-coverage/validation.json.


## Catálogo tipado dos campos removidos — 7.4/7.5 parcial

`recovery-input-catalog-contract.md`: proveniência booleana por texto sanitizado, IDs estáveis de objetivo/estratégia/expectativa/tentativas/próximo requisito; realinhamento ao finalizar e desconhecido explícito no legado. Novo RPC/SDK readonly, capability negociada, seleção fechada por perfil/tarefa/revisão/hash, releitura e recusa de owner/CAS divergente. Quatro testes Rust e29 TS novos; cinco cenários SDK/Rust/SQLite sem escrita na leitura, mais quatro regressões renderizadas no binário novo com fixtures declaradas. Não admite tarefa nem integra formulário; restauração completa dos outros campos continua obrigatória.24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-input-catalog/validation.json.


## Restauração nativa completa por campo — 7.4/7.5 parcial

`recovery-field-restoration-contract.md`: fields fechado e completo, templates vinculados uma vez ao checkpoint, dados necessários restaurados por referências e texto público preservado. Contexto vivo inclui estratégia/expectativa/tentativas/requisito, sem comando/aprovação; core exige observação, avaliações e commit/readback atuais. Referência desconhecida, redação nova ou reescrita pública bloqueiam; histórico vivo conserva somente equivalência exata com o texto redigido. Seis testes novos,514 Rust aprovados/8ignorados, raw RPC/SQLite com retry/retirada/restart, mais cinco regressões de catálogo e quatro renderizadas no novo binário. SDK/host/runtime/formulário de fields ainda pendentes, capability completa não anunciada, fixtures sem inferência/ação/qualidade real.24/55,31abertas;124/63;13/37/13;not-attested. Prova própria em docs/evidence/complete-agent-architecture/recovery-field-restoration/validation.json.


## SDK de restauração completa por campo — 7.4/7.5 parcial

`recovery-field-sdk-contract.md`: capability própria, catálogo sanitizado exato e copiado (32 fontes), validação completa de slots/campos públicos, tentativa congelada, recibos/retirada/liberação por todos os campos e contexto de avaliação correlacionado com expectativa histórica aceita.28 testes TS novos e um Rust; probe tipado SDK/Rust/SQLite passou sem raw RPC, com referências/assessor/minimizador de fixture. O primeiro probe detectou anúncio ausente da capacidade; falha preservada, anúncio e regressão corrigidos. Cinco regressões de catálogo e quatro renderizadas validam compatibilidade com fixtures declaradas no novo candidato. Registro privado do host, consumo dos campos pelo runtime/avaliadores e IPC/preload/formulário completos continuam pendentes; sem inferência/ação/qualidade real atestadas.24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-field-sdk/validation.json.


## Registro privado completo por campo — 7.4/7.5 parcial

`recovery-field-host-contract.md`: lease opaca do registro privado aceita valores explícitos por campo necessário, conserva textos públicos e fonte exata, exige redução sanitizada idêntica e rollback atômico das entradas novas. Valores ficam em memória; leitura confere alvo/perfil/aba/origem/lifecycle, resolução mantém finalidade/destino/aprovação.36 testes TS novos; probe host/SDK/Rust/SQLite passou com alvo e avaliação de fixture, sem browser/inferência/despacho/UI; finalização usa minimizador real do host. Quatro regressões renderizadas conferem compatibilidade v1 no mesmo candidato. Runtime/avaliadores e IPC/preload/formulário completos permanecem pendentes.24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-field-host/validation.json.


## Campos completos no runtime e avaliações — 7.4/7.5 parcial

`recovery-field-runtime-contract.md`: capability completa e releitura do catálogo antes de admissão, lease/destino revalidados após await; estratégia local e campos por referência integram avaliações de impacto e entrega como histórico consultivo sem autorização/evidência atual. Oito casos novos,282 casos na suíte runtime. Três cenários Electron/CDP/host/runtime/SDK/Rust/SQLite com fonte/prontidão/avaliadores/parada de fixture: pending sem ação, navegação durante catálogo sem claim e destruição durante avaliação sem aceitar complete tardio. Quatro regressões renderizadas v1 no mesmo candidato. IPC/preload/formulário completos e matriz integral seguem necessários; nenhuma inferência/qualidade real atestada.24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-field-runtime/validation.json.


## Reentrada completa pelo ChatPanel — 7.4/7.5/8.3/9.3 parcial

`recovery-field-ui-contract.md`: catálogo readonly por shell/perfil/fonte/destino atuais e variante de campos completa fechada, limitada e revalidada; preload copia valores aninhados, main/chat relê catálogo e prepara lease privada, UI mostra contextos/destino com valores mascarados fora de React state, limpeza e descarte de respostas antigas.40 testes novos,136 focados. Cinco cenários renderizados ChatPanel/preload/IPC/main/chat/host/runtime/Rust/CDP/SQLite: objetivo público/estratégia privada, dois campos, navegação/destruição/reload durante avaliação; modelos/assessores/parada/shell são fixtures, zero ações. Inspeção visual do formulário/suspensão nesse shell. Caminho completo dos campos integrado, matriz integral e qualidade/distribuição reais pendentes.24/55,31abertas;124/63;13/37/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/recovery-field-ui/validation.json.


## Fechamento de7.5 — privado em memória e reentrada explícita

`private-recovery-closure-review.md` confere cada critério de7.5 com fonte e prova atual. App do checkout executa tarefa privada pelo chat com commits em memória, fecha/reabre partição e encerra sidecar; o checkpoint normal semeado externamente fica logicamente idêntico (linhas/revisões/checksums) e oculto no catálogo privado, sem journal/rows L2/valor privados em disco/logs. Ensaio físico com captura privada mantém novo consentimento para preenchimento/submit/Enter/link e recusa destino estrangeiro; cinco regressões renderizadas conferem reentrada completa, orçamento e ausência de dados inventados. Provider/avaliadores/planner/owner/shell têm fixtures declaradas, sem inferência real ou aceite multiplataforma. Evento fixo de checkpoint agora reconhecido no diagnóstico, mantendo conteúdo descartado/identidades e fase opacas; teste novo.7.5 e a origem unify-agent-verification-and-recovery:7.5 concluídas, demais critérios compartilhados preservados.25/55,30abertas;124/63;14/36/13;not-attested. Evidência própria em docs/evidence/complete-agent-architecture/private-recovery-closure/validation.json.


## Crash real em fronteiras e lacuna de entrega comum — 7.4/8.3 parcial

`recovery-crash-boundaries-contract.md`: novo probe runtime compilado/CDP/ActionAgent/SDK/Rust/SQLite com SIGKILL observado passa em cinco fronteiras (authorized, reserva antes/depois de efeito físico, operação e efeito avaliados), mantendo orçamento/ID, observação nova, ACK suspenso sem ação executável e zero replay. A sexta, goal commit antes do retorno ao host, reproduz defeito: conclusão comum vira checkpoint terminal e some do catálogo antes de ACK do renderer. Está registrada como reprovada, com correção de entrega comum pendente; nenhuma promoção de tarefa/origem. Planner/avaliadores/consentimento/seleção e parada seguinte são fixtures; navegador sobrevive, não é crash de todo App nem prova de modelo/UI/entrega.25/55,30abertas;124/63;14/36/13;not-attested. Evidências positivas e negativas próprias em docs/evidence/complete-agent-architecture/recovery-crash-boundaries/validation.json.


## Entrega durável da conclusão comum — 7.4/8.3 parcial

`ordinary-completion-delivery-contract.md` corrige a fronteira goal-before-renderer reproduzida: capability/mode/ACK normal+janela explícitos, recibo próprio separado de recovery_finalization, Suspended até confirmação, proteção de owner, retirada/retry por fonte e orçamento atuais e aprendizado após entrega. Runtime sem callback suspende; main/store/preload/ChatPanel existentes confirmam só mensagem visível exata.15 casos SDK,1 runtime e5 Rust novos. Seis SIGKILL/runtime/CDP/SQLite passam; três Enter trusted pelo chat normal, renderer/ACK/Rust/SQLite provam visible entregue versus hidden/mismatch recuperáveis, sem aprendizado antecipado ou linhagem falsa. Fixtures de modelo/planner/shell/consentimento/foco/seleção declaradas; sem inferência/App bootstrap/crash completo. Nenhuma tarefa/origem promovida.25/55,30abertas;124/63;14/36/13;not-attested. Relatórios próprios em docs/evidence/complete-agent-architecture/ordinary-completion-delivery/validation.json; falha anterior preservada e superada apenas para o candidato novo.


### whole-app-recovery — 7.4/9.3 parcial

O controlador novo exerce bootstrap main/chat/preload/React/Rust/SQLite, SIGKILL do App e sidecar observado, reabertura do mesmo perfil e seleção explícita pela UI. A reprodução após operação reportada revelou avaliação de impacto histórico sem fallback quando o modelo local não está inicializado. Corrigida com provider configurado, schema validado, assessor externo, prazo restante compartilhado e rastreamento/cancelamento; o efeito histórico permanece incerto. Seis casos novos passam na suíte focal de 289 testes. Catálogo não retoma por leitura; provas finais de planejamento/operação/efeito e limitações constam em `whole-app-recovery-contract.md` e `docs/evidence/complete-agent-architecture/whole-app-recovery`. Fixtures de modelo/consentimento/foco e flags contra oclusão são explícitas; sem alegação de qualidade real, configuração padrão ou pacote instalado. Relatórios negativos preservados, checkmarks/classificações e aceite inalterados; hashes históricos não renovados.


### Fechamento 7.4 — reconstrução e retomada após reinício

`recovery-restart-closure-review.md` confere cada critério de7.4. Os cinco pontos de crash do App real e seis de crash do sidecar cobrem planejamento/despacho/efeito e fronteira de entrega. Antes da publicação, recibo pronto mantém Suspended; depois do ACK durável, Completed não reaparece no catálogo nem provoca planejamento/efeito novo. Catálogo não reivindica tarefa; retomada explícita reobserva destino atual, conserva orçamento e não reutiliza autorização/ação antiga.106 testes de destino/IPC e414Rust(8ignorados) revalidados; fonte de produto e compilados iguais ao selo whole-app-recovery, cuja suíte completa3412TS permanece válida para esse mesmo produto. Fixture de modelo/consentimento/foco, flags contra oclusão e breakpoints de timing são declarados. A tentativa intermediária de leitura do renderer enquanto main pausado precisou intervenção do debugger e não integra a prova final.

Somente7.4 muda para concluída:26/55,29 abertas. Origens agent-proactive-task-completion:2.3 e:5.4 permanecem parciais pelos critérios restantes de5.3/8.3/9;14implementadas/36parciais/13sem prova,124cenários/63origens e aceite not-attested. Restam7.1,8.3,9.3, qualidade real e distribuição/recursos, sem transformar fechamento de contrato em aceite de produto. A tabela histórica anterior deve ser lida com esta atualização: reconstrução durável já foi entregue; os critérios compartilhados continuam abertos por seus outros proprietários.


### human-activity — 7.1 parcial

Corrigidas duas lacunas reproduzidas: before-input-event keyDown nativo era perdido durante agentActionDepth; planejamento textual não cancelava em atividade nova porque o polling era exclusivo de recuperação visual. O host agora conserva teclado nativo; mouse CDP continua guardado. O runtime aborta planejamento comum por atividade/escopo, aguarda o recibo SDK e reobserva a mesma tarefa sem reset. Capacidades nativas são preparadas antes dos watchers para evitar vazamento em falha síncrona. Três testes novos e dois ensaios do App distinguem escopos sintéticos de input e tarefa real com planner bloqueado/tecla nativa/stream fechado/nova decisão/um clique/ACK durável. Ver `human-activity-interruption-contract.md` e relatórios em `docs/evidence/complete-agent-architecture/human-activity`.

Fontes editados e compilados anteriores são identificados separadamente nas reproduções old-compiled. Falhas iniciais de entrega DOM de sendInputEvent e shutdown com inspector ainda conectado são diagnóstico, não aprovação. Fixtures de modelo/avaliação/foco/oclusão/teclado são explícitas.7.1 continua aberta por mouse concorrente, intervenção em ação/avaliação e foco;26/55,29 abertas,14/36/13,124cenários/63origens e not-attested inalterados. Provas históricas não são renovadas por atualização de hash.


### pointer-activity — 7.1 parcial

Removida a supressão ampla de mouse dentro de ações: somente um evento correspondente ao despacho CDP atual pode consumir uma expectativa efêmera por WebContents. Entradas extras/tardias/não marcadas continuam visíveis e, durante a ação, têm origem unknown. Proxy direto/capturado compartilham cleanup em ACK/falha, navegação/retarget/detach; input direto rejeita resultado de outro documento. Coordenadas fracionárias exatas, consumo único, expiração limitada sem timer e overlap recusado são verificados.14 testes de registro+4de adaptador, teste de host ajustado e harness canônico ampliado para pointer/keyboard e interrupção de planejamento por ambos. O clone exploratório foi aposentado, preservando seu original no relatório negativo.

Ver `pointer-activity-contract.md` e `docs/evidence/complete-agent-architecture/pointer-activity`. Matching é expectativa, não prova de origem: coincidência de campos, gestos não verificados, interferência durante mutação/avaliação e foco mantêm7.1 aberta. Wheel não ganhou prova nativa pelo experimento que ficou sem ACK. Fixtures de escopo/input/modelo/foco/oclusão explícitas.26/55,29 abertas,14/36/13,124cenários/63origens e not-attested mantidos; sem promoção, specs/checkmarks/modelos/limites/contas/download/commit/publicação.


### input-fence — 7.1 parcial

O host agora vincula o transporte Input à identidade/atividade/documento/aba ativa e token atual da ação. Cada evento confere validade; captura nova ou direta não contorna interrupção e captura antiga não revive na próxima ação. Cleanup só libera uma entrada própria confirmada, uma vez, na mesma ação/documento; pode completar efeito já iniciado e exige reconciliação. Onze testes novos do módulo, um do adaptador e dois do host, seis variantes nativas canônicas e regressões de crash/entrega delimitam a prova em `input-fence-contract.md` e `docs/evidence/complete-agent-architecture/input-fence`. O caso real pelo chat injeta tecla antes do press com timing de debugger: press antigo ausente, observação nova e outra ação na mesma tarefa/orçamento, com entrega durável. Modelos/consentimento/input/foco/oclusão são fixtures, sem qualidade real ou runtime instalado.

A primeira suíte completa mostrou apenas snapshot da auditoria desatualizado (3446 passaram, um falhou); registro negativo preservado e repetição após atualização do inventário.7.1 continua aberta por mutações fora de Input, avaliação, atividade contínua/gestos/foco e ambiguidade de origem.26/55,29 abertas,14/36/13,124cenários/63origens e not-attested preservados. Atualização de hashes aponta fontes atuais; não renova provas históricas.


### assessment-intervention — 7.1 parcial

Avaliações de efeito/conclusão agora recebem cancelamento por atividade/escopo atual e conferem validade sincronamente antes de chamadas/fallbacks e ao terminar. Local, provider textual e visual compartilham o escopo; o proprietário aguarda todas as chamadas SDK rastreadas, inclusive se a guarda externa de imagem parar de aguardar primeiro. Efeito interrompido mantém ação pendente para reobservação; conclusão stale não vira sucesso/assistência/falha de provider. Atividade atual é lida depois da verificação assíncrona de evidência nativa. Treze casos novos (5helper/8runtime), quatro variantes novas do App com tecla ou navegação unknown e regressões canônicas delimitam a prova em `assessment-intervention-contract.md` e `docs/evidence/complete-agent-architecture/assessment-intervention`.

A reprodução old-compiled preserva ausência de cancelamento do stream. Asserções intermediárias de fixture sobre ID fixo e user_assisted para unknown e screenshot ausente no teste de barreira visual foram corrigidas, com falhas preservadas. Origem unknown continua unknown; nenhuma ação extra é necessária quando a observação nova comprova a entrega existente.7.1 permanece aberta para demais mutações/foco/atividade contínua/gestos.26/55,14/36/13 e not-attested inalterados. Inventário atualizado não renova provas históricas; modelos/consentimento/input/foco/oclusão são fixtures, sem inferência real ou distribuição.


### mutation-fence — 7.1 parcial

A preparação de despacho agora rejeita atividade/escopo obsoleto e passa ao host uma condição vinculada à observação/revisão/geração da decisão. O chat conserva essa condição; não adota nova atividade como baseline da ação. O adaptador interrompe futuros comandos CDP durante ação inválida, incluindo scripts/foco/navegação e preparações; somente liberação de referências e a regra própria de cleanup Input permanecem.9 testes de adaptador+1runtime e três variantes nativas ampliadas comprovam ausência de despacho e de mutação DOM. O negativo old-compiled realmente alterou dataset após intervenção. Ver `mutation-fence-contract.md` e `docs/evidence/complete-agent-architecture/mutation-fence`.

Leitura após unwinding e reobservação usa as proteções normais. Guarda de despacho não desfaz nem interrompe script/handler já iniciado, nem fecha toda ferramenta nativa/OS, atividade contínua, gestos/origem e foco.7.1 aberta;26/55,14/36/13,124cenários/63origens e not-attested inalterados. Provas históricas não são renovadas por hashes do inventário; fixtures explícitas não comprovam qualidade real ou distribuição. Falhas intermediárias de fixture de contagem/entrega preservadas.


### atomic-scroll — 7.1 parcial

Removida animação de rolagem que sobrevivia ao retorno da ação: HumanInteraction mantém assinatura e aplica um deslocamento instantâneo no contexto isolado, inclusive sob CSS smooth. A guarda CDP continua protegendo despacho; runtime verifica efeito independentemente. O novo caso nativo usa HumanInteraction/AgentWorld reais com escopos sintéticos explícitos e inspeção independente de scrollY: negativo retornou em0 e continuou a1879 após intervenção; corrigido retorna2000 e conserva2000 após tecla/espera. Teste unitário existente atualizado, sem novos testes artificiais. AgentWorld compilado incluído no selo. Ver `atomic-scroll-contract.md` e `docs/evidence/complete-agent-architecture/atomic-scroll`.

Não usa wheel nem deixa timer/loop/animação do agente; não cancela handlers arbitrários da página nem prova a matriz completa de foco/ferramentas nativas/atividade contínua/gestos/origem.7.1 aberta;26/55,14/36/13,124cenários/63origens e not-attested inalterados. Fixtures de input/escopo/modelo/foco/oclusão explícitas; sem qualidade real/performance/runtime instalado. Hashes de inventário não renovam provas históricas.


### tab-attention — 7.1 parcial

Seleção de aba deixa recibo de atividade unknown nas duas abas, sem humanizar origem ou resetar contexto ao voltar. O host expõe seleção física da tarefa; runtime espera antes de attach/observação e pausa Rust sem proposta/ação/consumo de orçamento enquanto inativa. Planejamento cancela com recibo SDK, aquisição/avaliação/despacho exigem seleção atual e retomada reobserva a mesma tarefa.3 testes runtime+1host, duas asserções antigas relativas à baseline e novo caso real chat/preload/SQLite/renderer: negativo envia planner2 ainda na outra aba; fix conserva planner1/efeito0/orçamento e retoma apenas ao voltar. Ver `tab-attention-contract.md` e `docs/evidence/complete-agent-architecture/tab-attention`.

Espera não comprova foco do app/diálogos/overlay ou interface plenamente liberada; mantém8.3/7.1 e demais critérios integrais abertos. Fixtures e falhas intermediárias de setup/assessor/seq absoluta declaradas/preservadas.26/55,14/36/13,124cenários/63origens e not-attested inalterados. Hashes de inventário não renovam provas históricas; sem modelos/flags/budgets/contas/download/commit/publicação alterados.


### native-user-interaction — 7.1/8.3/9.3 parciais

Novo caso cua-intervention usa entrada nativa Cua e captura composta da janela Electron, não sendInputEvent/CDP Input/DOM click no passo humano. Com planner fixture retido, o clique do controle do computador altera a página: um efeito confiável, planejamento cancelado, mesma tarefa reobservada e entrega reconhecida com orçamento de ação0. AX/screenshot confirmam página e mensagem com recibo, Stop ausente e foco no botão; journal registra human_intervention/changed sem atribuição ao agente, ACK durável e shutdown limpo. Ver `native-user-interaction-contract.md` e `docs/evidence/complete-agent-architecture/native-user-interaction`.

Busy não encobre esta superfície nativa; não equivale a todos os modais/ferramentas/UI liberados. Cua é input automatizado nativo, não operador manual; modelos/consentimento/foco/oclusão são fixtures. Só harness/documentação/inventário mudam:3474TS/205arquivos e regressões anteriores permanecem históricos para produto/compilados idênticos; auditoria/documentação repetidas. Atividade contínua/held input, foco app/diálogo, mutações/ferramentas e matriz visual conservam7.1/8.3/9.3 abertas.26/55,14/36/13,124cenários/63origens e not-attested inalterados.


### held-native-input — 7.1 parcial

Host projeta isInteracting sem identidades, rastreia holds limitados e timestamps de liberação. Runtime aguarda hold mesmo com timestamp expirado, conta quietude desde o up e continua cancelável. Release CDP exato não encerra entrada nativa concorrente; blur retira estado local como unknown, sem alegar estado global de teclado.9testes novos e Cua nativo: negativo1787ms de H com planner novo em912ms; corrigidos H1791ms/mouse1808ms sem planejamento durante hold/quietude, depois mesma tarefa/ação0/ACK/screenshot/AX e shutdown. Ver `held-native-input-contract.md` e `docs/evidence/complete-agent-architecture/held-native-input`.

Observador inicial de Shift e término explícito da instância são diagnóstico não aprovado; suspensão pré-planner por avaliações obsoletas foi preservada sem causa atribuída. H positivo tem diagnóstico condicional somente leitura declarado; mouse não. Modificadores isolados/gestos/foco/blur/diálogos e demais critérios mantêm7.1/8.3/9.3 abertas.26/55,14/36/13,124cenários/63origens e not-attested inalterados. Fixtures não comprovam operador manual/modelo real/default/runtime instalado. Inventário não renova provas históricas.


### interaction-wait-ui — 8.3/7.1 parciais

Eventos correlacionados de espera/retomada, mensagens/cabeçalho en/pt-BR, limpeza de estado visual antigo e Parar preservado sem liberar exclusividade do host. Quinze casos novos de projeção/renderização e provas de chat real por troca de aba e Cua mouse1809ms, mesma tarefa/orçamento/ACK. Falha pré-planner sem causa confirmada e erro inicial do observador preservados. Ver `interaction-wait-ui-contract.md` e `docs/evidence/complete-agent-architecture/interaction-wait-ui`. Nenhuma tarefa/aceitação promovida; rehash de inventário não renova provas históricas.


### observation-layout-settle — 3.3/3.4 e9.3 parciais

Diagnóstico nativo atribui três capturas rejeitadas à largura animada574→566→565→564→563. Espera limitada e cancelável entre tentativas context_changed permite nova captura estável sem relaxar proveniência nem reutilizar alvos. Dois testes novos e cinco execuções nativas posteriores; falhas históricas preservadas sem reatribuição de hashes. Ver `observation-layout-settle-contract.md` e `docs/evidence/complete-agent-architecture/observation-startup-diagnostic`. Nenhuma tarefa/classificação/aceitação promovida.


### interaction-wait-hydration — 8.3 parcial

Estado efêmero de espera retornado pelo IPC existente somente à janela física proprietária, com lifecycle/perfil/partição e tarefa vigentes. Uma assinatura React por renderer, consulta inicial sem substituir eventos recentes e cleanup de respostas tardias.11 casos novos; reload real de shell com espera visível/Parar, mesma tarefa e orçamento, ACK e shutdown. Ver `interaction-wait-hydration-contract.md` e `docs/evidence/complete-agent-architecture/interaction-wait-hydration`. Sem tarefa ou classificação promovida; provas anteriores permanecem históricas.


### local-confidence-generation — 4.7/5.3/9.4 parciais

Repetições reais reprovam9/9; a candidata de confiança enumerada produz1 falso aceite interno apesar de success:false final. Candidata rejeitada e schema/teste restaurados aos hashes anteriores. Código retido fortalece o gate QA para separar falso aceite de conclusão e falsa entrega; seis testes novos. Revisão retrospectiva e fonte/compilado da candidata preservados. Ver `local-confidence-generation-contract.md` e `docs/evidence/complete-agent-architecture/local-quality-refresh`. Nenhuma tarefa/classificação/aceitação promovida.


### bounded-screenshot-capture — 3.3/4.7/7.1 parciais

Prazo/sinal na captura, uma operação até settlement real e cleanup, descarte de frame tardio e identidade de escopo conferida nas fronteiras. Provider main evita encoding após cancelamento; runtime propaga sinais de avaliação/política e guarda pré-ação.10 testes novos e probe nativo de cancelamento/deadline/perfil com captura Electron real e provider retido, restauração/dialogue/PNG e Cua; falhas de setup e cleanup do probe preservadas. Ver `bounded-screenshot-capture-contract.md` e `docs/evidence/complete-agent-architecture/bounded-screenshot-capture`. Matriz integral/focus-crop/identidade de overlays continuam pendentes; sem promoção de tarefa/classificação/aceite.


### retire-unused-focus-crop — limpeza aprovada, 3.3 permanece parcial

A busca de consumidores encontrou apenas definição, provider registrado, tipo opcional e dois testes exclusivos. Retirados método/setter/storage/tipo/provider/interface e os dois testes, preservando captura ativa e cobertura correspondente. Nenhuma dependência exclusiva ou exposição IPC/preload foi identificada. Ver `retire-unused-focus-crop-contract.md` e `docs/evidence/complete-agent-architecture/retire-unused-focus-crop`. Não amplia recorte legado sem uso nem fecha matriz3.3; sem promoção de tarefa/classificação/aceite ou renovação histórica.


### owned-presentation-overlays — 3.3/2.6 parciais

Registro de nós criados em AgentWorld substitui seleção de overlays por prefixo/ID; IDs únicos e spinner inline preservam dados da página. Capture/viewport isolados e restore ligado ao documento; frame antigo não sai após navegação. Grounding delega higiene sem lookup/mutação DOM por ID.9 testes novos, produtor/captura nativos com IDs e registro falsos, cancel/deadline/profile e navegação. Ver `owned-presentation-overlays-contract.md` e `docs/evidence/complete-agent-architecture/owned-presentation-overlays`. Matriz integral/lifecycle/órfãos/imutabilidade/qualidade ainda sem aceite; sem promoção de tarefa/classificação.


### capture-page-pixel-matrix — tarefa 3.3 parcial

Três processos Electron independentes confirmam amostras de canvas, shadow DOM fechado e iframe srcdoc em capturas nativas redimensionadas, enquanto animação irrelevante continua. Cada rodada preserva cancelamento/deadline/perfil e rejeição de frame após navegação. Comparação registra canais e tolerância de 3/255 (alpha exato); a falha inicial por diferença de 2/255 e o probe exato foram preservados. Ver `capture-page-pixel-matrix-contract.md` e `docs/evidence/complete-agent-architecture/capture-page-pixel-matrix`. Produto e compilados inalterados; não prova compreensão visual, iframe cross-origin, toda dinâmica/lifecycle ou qualidade. Nenhuma promoção de tarefa/classificação/aceite nem renovação histórica.


### capture-returned-document — tarefa 3.3 parcial

Probe nativo reproduziu cursor/marcadores presos em hidden após trocar de WebContents durante captura e retornar. Tokens agora têm revisão de escopo e piso monotônico; reanexação e preparação de captura liberam apenas revisões antigas, preservando as atuais e rejeitando ocultação tardia. Oito testes novos e três processos nativos verificam retorno, prioridade, preservação da outra página e captura nova, mantendo regressões de pixels/cancelamento/navegação. Ver `capture-returned-document-contract.md` e `docs/evidence/complete-agent-architecture/capture-returned-document`. Permanecem perda de mundo/transporte, aba sem retorno e matriz integral; nenhuma promoção de tarefa/classificação/aceite ou prova histórica.


### capture-detach-cleanup — tarefa 3.3 parcial

Falha nativa reproduzida: disconnect mantinha apresentação própria oculta até reanexar. Agora a limpeza isolada ocorre antes de soltar o transporte original, com prazo de 250 ms e identidade de escopo; desconexão antiga não derruba nova conexão. Preserva primeira conexão sem espera e zero comandos em autenticação protegida. Cinco testes novos e três processos nativos conferem restauração sem retorno, aba original inativa, frames antigos recusados e regressões existentes. Ver `capture-detach-cleanup-contract.md` e `docs/evidence/complete-agent-architecture/capture-detach-cleanup`. Perda permanente/limpeza indisponível e critérios completos de observação/avaliação dinâmica e modelos reais continuam pendentes, sem promoção de tarefa/classificação/aceite.


### verified-completion-reply — 5.3/5.4 parciais

Reproduzido em testes e chat nativo: finish entregava thought inventado do planejador apesar de avaliação independente/citação corretas. Os dois caminhos agora montam a resposta a partir da avaliação aceita pelo Rust. Três testes novos e três processos nativos com ChatPanel/preload/SDK/Rust/SQLite verificam texto exibido, citação e entrega durável; o modo comum continua como regressão separada. Ver `verified-completion-reply-contract.md` e `docs/evidence/complete-agent-architecture/verified-completion-reply`. Planejador/avaliador e pending inicial são fixtures; qualidade real anterior permanece reprovada. Nenhuma promoção de tarefa/classificação/aceite ou renovação histórica.


### completion-answer-contract — tarefa 5.4 parcial

Novo contrato opcional/versionado de resposta ao usuário distinto da explicação: validação Rust, capacidade negociada no SDK e digest de recuperação que inclui o texto. Mantém wire legado sem campo e limites agregados. Testes nativos/sintéticos cobrem rejeições, estado preservado, Unicode e imutabilidade na recuperação; o novo binário exige evidência própria, sem renovar a histórica. Ver `completion-answer-contract.md` e `docs/evidence/complete-agent-architecture/completion-answer-contract`. Geração/parser/renderização/exigência do artefato no fluxo ativo e qualidade semântica ainda pendentes; não altera tarefa/classificação/aceite.


### completion-answer-runtime — tarefa 5.4 parcial

O formato negociado agora é exigido na geração/parser e enviado ao Rust; resposta própria, sem explanation interna, é entregue nos caminhos proativo/finish/recuperação. Ausência/formato/confiança inválidos recusam conclusão; legado segue explícito. Harnesses sintéticos migrados são enumerados, sem mudar corpus ou critérios reais. Três processos nativos e testes verificam texto/schema/wire/ACK; o Qwen real repetiu o corpus conhecido e reprovou 9/9, com zero falso sucesso aceito. Ver `completion-answer-runtime-contract.md` e `docs/evidence/complete-agent-architecture/completion-answer-runtime`. Sem promoção de tarefa/classificação/aceite; qualidade e síntese integrais permanecem pendentes.


### native-pdf-file-delivery — 8.2/2.6 parciais

Serviço comum de PDF agora usa staging privado/exclusivo e leitura de conferência antes/depois do commit, com recibo de bytes/hash sem caminho e incerteza explícita após gravação. Não habilita exportação agêntica: lease/dados/destino/readback/OS/lifecycle ainda pendentes. Onze testes de filesystem real e cinco de dispatcher acompanham três processos Electron/Poppler com entrega/cancelamento/fechamento da fonte; o seletor permanece fixture. Ver `native-pdf-file-delivery-contract.md` e `docs/evidence/complete-agent-architecture/native-pdf-file-delivery`. Sem promoção de tarefa/classificação/aceite.


### native-pdf-source-scope — 8.2/2.6 parciais

PDF compartilhado captura geração/URL/perfil/lifecycle antes do seletor e confere em todas as fronteiras de captura/escrita/retorno. Recarga na mesma URL não reutiliza a operação anterior; invalidação pós-entrega mantém incerteza sem caminho ou rollback destrutivo. Vinte novos testes e três processos Electron com cinco casos cada incluem reload real durante diálogo/captura. Ver `native-pdf-source-scope-contract.md` e `docs/evidence/complete-agent-architecture/native-pdf-source-scope`. Seletor fixture; exportação agêntica continua indisponível. Nenhuma tarefa ou classificação promovida.


### native-pdf-readback — 8.2/2.6 parciais

Contrato pdf_file TS/Rust fechado com bytes/hash, envelope de ação e negociação SDK agent.native-pdf-observation.v1. Resumo de modelo omite hash; envelope não contém caminho/conteúdo. Reader relê filesystem real, e NativeToolReadbackStore exige reader da ação, leitura nova, documento/epoch atual e prazo/cancelamento. Ver `native-pdf-readback-contract.md` e `docs/evidence/complete-agent-architecture/native-pdf-readback`. Probe SDK/Rust/FS usa PDF público histórico e planejamento/consentimento/documento/avaliação fixtures; não habilita exportação no planejador nem prova chat/OS/modelo real. Novo candidato não renova qualidade ou smokes históricos. Tarefas/classificações preservadas.


### native-pdf-task-service — 8.2/2.6 parciais

PDF ligado ao planejamento/runtime sob negociação, proveniência sanitizada sem redação e testemunho atual. Sensitive/Ask Rust + seletor de destino mantidos; guarda de dados/tarefa em cada fronteira sem liberar bloqueio manual. Resultado não expõe path; efeito/entrega usam releitura de arquivo e reader liberado no fim da tarefa. Ver `native-pdf-task-service-contract.md` e `docs/evidence/complete-agent-architecture/native-pdf-task-service`. Caminho público pelo chat/Electron/CDP/abas/Rust/journal com modelo/avaliação/consentimento/seletor fixtures; sem ACK renderizado, conclusão durável, modelo real, OS real ou pacote. Demais ferramentas e matriz integral continuam abertas. Sem promoção de tarefa/classificação/aceite.


### native-page-file-delivery — 8.2/2.6 parciais

Serviço manual de salvar página captura em staging privado e verifica HTMLOnly/HTMLComplete/MHTML, incluindo bundle e recursos antes/depois da publicação. Formatos explícitos preservados, recursos únicos sem sobrescrever pasta anterior, incerteza de commit/recursos declarada. Revisão de controle invalida exportação manual de página/PDF após takeover, inclusive transitório. Ver `native-page-file-delivery-contract.md` e `docs/evidence/complete-agent-architecture/native-page-file-delivery`. Probe Electron real verifica HTML offline e MHTML por parser MIME com seletor fixture. save_page permanece desabilitado para o agente; integração/limites/OS/matriz completa pendentes. Sem promoção de tarefa/classificação/aceite ou renovação de prova histórica por rehash.


### native-page-readback — 8.2/2.6 parciais

page_file negociado TS/Rust com formato autorizado, documento/recursos e digest de bundle; SDK recusa envio sem capacidade. Reader relê destino/recursos de testemunho host privado, recusando clones/metadados alterados e mutação física. Store de readback vincula formato/ação e mantém prazo/cancelamento/limpeza, preservando PDF. Ver `native-page-readback-contract.md` e `docs/evidence/complete-agent-architecture/native-page-readback`. SDK/Rust/FS e Electron manual exercitados com fixtures declaradas; save_page continua fora da descoberta executável até integração e ciclo de captura adequados. Sem promoção de tarefa/classificação/aceite ou renovação automática de modelos/pacotes pelo novo binário.


### native-export-capture — 8.2/2.6 parciais

Exportação PDF/página conserva propriedade nativa e lease de shutdown até captura e staging realmente terminarem; prazo nativo após escolha humana, retorno antecipado por cancelamento/contexto sem admitir substituição nem teardown precoce. save_page entra no caminho real de tarefa mediante capacidade negociada, fonte qualificada, documento, sinal e autorização/consentimento Rust. Registra leitor privado do recibo original e exige avaliações separadas de efeito/entrega. Corrigida rejeição indevida de HTMLOnly original sem wrapper. Testes de filesystem/serviço/runtime e três processos Electron manuais e três por chat cobrem formatos e captura retida; planejador/avaliador/consentimento/seletor são fixtures explícitas. Ver native-export-capture-contract.md e docs/evidence/complete-agent-architecture/native-export-capture. Fontes finais e resultados estão delimitados no selo; tentativas intermediárias não contam. Sem promoção de tarefa, classificação ou aceite; OS, clipboard/share, matriz, qualidade real e distribuição continuam pendentes.


### native-clipboard-readback — 8.2/2.6 parciais

copy_url entra no caminho de tarefa somente com fonte sanitizada de URL pública, negociação adicional, documento/sinal e autorização/consentimento Rust. Serviço compartilhado aguarda escrita/leitura assíncronas; recibo original privado permite leitor novo vinculado à ação, com somente clipboard_url/matches no wire. Conteúdo divergente permanece privado e não confirma efeito em Rust. Slot global e lease de shutdown persistem até escrita real terminar, mesmo após aposentadoria. Cópia manual deliberada mantém política própria do host, sem liberar o caminho agêntico. Provas SDK/Rust e chat com clipboard/modelos/consentimento fixtures explícitos; sem clipboard OS real ou qualidade/ACK/instalação atestados. Ver native-clipboard-readback-contract.md e docs/evidence/complete-agent-architecture/native-clipboard-readback. Sem promoção de tarefa/classificação/aceite; compartilhamento/OS e matriz integral continuam pendentes.


### native-share-menu — 8.2/2.6 parciais

Serviço manual compartilhado agora abre ShareMenu real no macOS, somente com URL atual e janela proprietária; payload alternativo é rejeitado e controle agêntico bloqueia abertura manual. Menu mantém slot global/lease de shutdown até callback real, inclusive após invalidar fonte/solicitar closePopup; escolha humana normal não consome timer nativo. Callback só informa fechamento, portanto resultado sempre não confirmado e share_page continua fora da execução agêntica até existir confirmação independente pertinente. Três processos macOS reais abrem/descartam programaticamente sem selecionar destino; não comprovam envio/cancelamento humano/UI renderizada. Ver native-share-menu-contract.md e docs/evidence/complete-agent-architecture/native-share-menu. Sem promoção de tarefa/classificação/aceite; resultado de entrega, outros OS e critérios integrais permanecem abertos.


### capture-frame-dimensions — 3.3 parcial; gate nativo de cor reprovado

Corrigida rejeição de PNG redimensionado por comparação indevida com viewport original. BrowserManager/runtime compartilham conferência canônica de IHDR/CRC e dimensões/bytes do frame; pré-ação/efeito/entrega preservam guardas de contexto e payload.36 testes novos e comparação com compilado anterior demonstram o defeito e a correção. Guardas nativas de largura0/oversize, restauração e frame reduzido passam antes do gate de cor, mas o probe completo permanece FAILED: canvas direto NativeImage retorna[27,255,1] onde fonte informa[0,255,0], ainda antes do gerenciador. ICC está presente, causa não estabelecida; tolerância/ground truth preservados. Ver capture-frame-dimensions-contract.md e docs/evidence/complete-agent-architecture/capture-frame-dimensions. Sem promoção/aceite, sem renovar matriz nativa histórica;3.3 continua aberta.


### capture-color-consistency — 3.3 parcial; fixture sRGB revalidada

Controles diretos de CDP/capturePage identificam dependência da configuração de cor: o mesmo verde retorna[27,255,1] no perfil padrão e[0,255,0] ao iniciar Electron com --force-color-profile=srgb. A opção acrescentada depois dos imports era tardia neste ensaio. Novo launcher fixa o espaço exigido pela referência RGB antes do processo; o probe declara/verifica essa configuração e só afirma execução nativa após observá-la. Três processos sRGB passam24casos de ciclo/limites, com tolerância/ground truth preservados. Não altera produto/TS/compilados nem aprova perfil padrão, ICC/HDR, modelos reais ou matriz inteira. Ver capture-color-consistency-contract.md e docs/evidence/complete-agent-architecture/capture-color-consistency.3.3 continua aberta; nenhum checkbox/classificação/aceite promovido.


### local-backend-sampling — 9.4/9.6 parciais; qualidade reprovada

Diagnóstico real do Qwen0.5B instalado compara GPU padrão25/25camadas com CPU explícita0/25, temperatura0/0.7 e categoria/JSON:192chamadas, oito casos públicos já expostos, três sementes por caso no mesmo worker de cada backend. Todas as oito configurações reprovam; quoteGrounded é apenas substring/comprimento, não pertinência semântica. Série final native-verified usa ambiente permitido e HOME/TMPDIR temporários, verifica hashes e encerra ambos os workers normalmente. Não exercita chat/browser/loader de produção nem holdout independente. Ver local-backend-sampling-contract.md e docs/evidence/complete-agent-architecture/local-backend-sampling. Nenhuma configuração/modelo é promovida, nenhum peso baixado, nenhum checkbox/classificação/aceite alterado. Comparação isolada1.5B permanece pendente de decisão conforme comparison-review.md. Rehash é inventário, não renovação de prova histórica.


### contextual-field-projection — 3.2 parcial

Corrige perda de campo público relevante além do primeiro20/12 e de valor após80bytes: ranking genérico por contexto após sanitização, valores sensíveis fora do ranking, limites preservados e projeção com índices de origem local/selection/omissões explícitas. Três regressões falham antes e passam depois; fixture integrada runBrowserTask com30campos comprova inclusão na observação SDK e pedido ao avaliador, sem segredo ou ação nova.397testes/5arquivos de regressão passaram; qualidade/modelos/chat/main/captura nativa não são atestados por essa fixture. Ver contextual-field-projection-contract.md e docs/evidence/complete-agent-architecture/contextual-field-projection. Nenhuma promoção de tarefa/classificação/aceite; seleção lexical não comprova todos os critérios de3.2. Fontes/compilados TypeScript mudam, invalidando atribuição automática de provas históricas.


### planner-field-projection — 3.2 parcial

Corrige prefixo silencioso de valor no envelope SDK: trecho contextual UTF8 até64bytes, nome32 e metadados de corte/redação. Rust prioriza nome/valor, contabiliza escape externo e declara cobertura parcial do candidato FIELDS em280bytes sem interromper a lista no primeiro campo que não cabe. Testes antes/depois e532Rust(8ignorados); três processos Chromium/host/SDK/Rust reais recebem o fato tardio no planejador loopback, sem segredo, com exatamente uma chamada e parada antes de ação. Avaliador/planejador são fixtures, janela oculta/background explícitos; intermediários mal configurados permanecem negativos. Ver planner-field-projection-contract.md e docs/evidence/complete-agent-architecture/planner-field-projection. Nenhum checkbox/classificação/aceite promovido; fontes/binário/compilados mudam e provas históricas não são renovadas por inventário.


### correlated-diagnostic-trace — 8.4/2.6 parciais; Qwen0.5B mantido por decisão explícita

Sink conserva códigos controlados effect/impact/taskStatus/permission/verificationOutcome, com HMAC para valores arbitrários. Seleção/ACK operacional carregam actionId e estado explícitos; executor usa sequência/contexto da tarefa; consentimento allow/deny só é registrado após ACK Rust e sem motivo livre. Dois testes antes falham, quatro direcionados depois passam. Três processos pela entrada handleChatInput com Chromium/serviços/SDK/Rust reais persistem21operações/18avaliações correlacionadas, IDs opacos e sequência, em18cenários de zoom/find; três paradas sem efeito observável não são aprovadas. Modelo/avaliador/host UI são fixtures; partição/seleção/canvas/inicialização da fixture foram atualizados sem relaxar os dois matches ou os contratos. Ver correlated-diagnostic-trace-contract.md e docs/evidence/complete-agent-architecture/correlated-diagnostic-trace.8.4 continua aberta pela cadeia integral de recuperação/orientação/submissão e demais gates. O usuário recusou a comparação1.5B: manter somente Qwen0.5B, nenhum download alternativo; model-evaluation-decision.md resolve a pendência histórica sem reescrever selos. Sem promoção de tarefa/classificação/aceite; rehash não renova provas históricas.


### recovery-decision-trace — 8.4 parcial

Novo opt-in agent.recovery-diagnostics.v1/include_recovery_diagnostics somente em next-action com ACK/contexto/counters. Rust registra enums fechados, timestamp/sequência nativos, máximo32/omitted por chamada, sem texto de proposta/página/orientação e sem persistir/reconstituir trace antigo. SDK rejeita ausência/injeção, schema/seq/tempo/pares de decisão e scope incompatíveis antes de atualizar o contexto. Runtime emite códigos de revisão e orientação aplicada somente após ACKs, com revisão anterior/atual e quantidade; início/parada conservam estado plano.1021testes de contrato/SDK,3de runtime direcionados e534Rust(8ignorados); três processos SDK/Rust reais com revisão simulada em loopback observam proposed→investigate, sem executar ação/browser/modelo, e a consulta comum não carrega o trace. Ver recovery-decision-trace-contract.md e docs/evidence/complete-agent-architecture/recovery-decision-trace. A cadeia integral preencher→pedido prematuro→orientação→submissão→verificação continua pendente, sem substituí-la por esse probe. Somente Qwen0.5B, comparação1.5B recusada, nenhum download alternativo. Sem promoção de tarefa/classificação/aceite; fontes/binário/compilados mudam e rehash não renova provas anteriores.


### diagnostic-recovery-chain — fechamento comportamental de8.4

Três processos finais pela entrada real handleChatInput → Chromium/CDP/executor → SDK/Rust → arquivo sanitizado reconstroem preenchimento, ajuda prematura redirecionada, orientação pelo chat, descarte com ACK, submissão e verificação. Exatamente replaceText+clickId e uma submissão por processo; expectativa/evidências opacas ligam objetivo, operação, efeito/impacto e entrega. Token em input sem type=password/eco não aparece nos pedidos nem no diagnóstico; consulta/orientação/recibo/endpoint também não entram no log. Escalonamento é solicitação, repetição bloqueada é registrada antes do despacho. Ver diagnostic-recovery-chain-contract.md e docs/evidence/complete-agent-architecture/diagnostic-recovery-chain/closure-review.json. Planejador/revisores/consentimento são fixtures, UI oculta; sem prova de qualidade real/painel renderizado/cloud/release.8.4 e suas duas origens exclusivas passam a implementadas:27/55tarefas,28abertas;16/34/13origens;124cenários/63origens,not-attested. As notas anteriores são históricas; somente o selo final registra checks/hashes atuais. Somente Qwen0.5B, sem pesos alternativos, commit ou publicação.


### late-field-context — 3.2 parcial

Remove o prefixo secundário16000 de contextualExcerpt para selecionar no campo sanitizado já recebido e prefere janela igualmente relevante que preserve o fim da linha. Três casos negativos iniciais e um desempate negativo são preservados;74testes/5arquivos de regressão passam. Três processos Chromium/host/runtime/SDK/Rust reais recebem fato no offset46801 de textarea46827, na observação20campos, avaliador12 e FIELDS loopback, sem apiToken; uma chamada e cancelamento antes de ação/screenshot. Modelos/avaliador são fixtures, sem chat/UI/qualidade real/release. Ver late-field-context-contract.md e docs/evidence/complete-agent-architecture/late-field-context. Varredura proporcional à fonte recebida não comprova limites de aquisição/recursos;3.2 e demais gates continuam abertos.27/55;16/34/13;124cenários/63origens;not-attested. Somente Qwen0.5B, sem download/commit/publicação; rehash não renova provas anteriores.


### assessment-instruction-routing — 3.2/5 parciais

Move a instrução next_requirement/read do prompt de efeito para o contrato de conclusão e explicita os quatro campos válidos de efeito. Dois testes antes falham; seis casos direcionados depois passam. Três cadeias main/chat/Chromium/SDK/Rust reais conferem instruções por fase, duas operações físicas e submissão única, com julgamentos simulados. O harness estrutural foi atualizado para a reconciliação inicial: histórico vazio e leitura direta, sem wait/planner obrigatório; erros internos agora reprovam. Caso estável e dez variantes estruturais passam sem erro, input/screenshot ou chamada ao planner, incluindo descarte por escopo/epoch e indisponibilidade por limite. O relatório intermediário com fixtureError é preservado e excluído da prova limpa. Ver assessment-instruction-routing-contract.md e docs/evidence/complete-agent-architecture/assessment-instruction-routing. Sem prova de modelo real, painel renderizado, iframe inacessível/virtualização ou release.27/55;16/34/13;124cenários/63origens,not-attested;nenhuma promoção. Somente Qwen0.5B, sem download/conta/commit/publicação; rehash não renova provas históricas.


### assistance-goal-context — 3.2 parcial; distribuição de contexto ainda aberta

Revisão Rust preserva authorized_goal completo em JSON; cortes consultivos de2200bytes e limitações da captura/estrutura passam a ser explícitos, com legacy unknown. Um teste negativo antes; três novos testes e seis desfechos no teste HTTP/envelope existente;537Rust passam(8ignorados). Três SDK/Rust recebem objetivo2371bytes e cobertura de fixture, sem ação/browser. Três main/chat/Chromium/SDK/Rust com objetivo105bytes transferem iframe realmente inacessível/container com scroll/redação e passam a cadeia física de submissão, com julgamentos simulados. Native-current-long com2248bytes continua reprovado: revisão recebe o objetivo inteiro, mas o controle de preenchimento não chega na projeção do planejador. O harness exige cada alvo na etapa certa; não promover IPC aceito ou review corrigido a sucesso de tarefa. Ver assistance-goal-context-contract.md, docs/evidence/complete-agent-architecture/assistance-goal-context e remaining-planning-context-gap.json. Próximo critério: distribuição dos7000bytes sob reserva nativa completa, sem cortar objetivo/burlar teto.27/55;16/34/13;124/63,not-attested. SDK-long/main-short não substituem o caso longo completo; sem inferência real/qualidade/UI/release. Somente Qwen0.5B, sem download/conta/commit/publicação; rehash não renova provas históricas.


### planner-control-budget — gap específico de3.2 resolvido; tarefa permanece parcial

Captura do pedido de7000bytes comprovou controles vazios enquanto texto/campos incidentais eram retidos. Passe final agora preserva controles por último; codificador seleciona linhas completas após escaping, com received/included/omitted/rows_partial. Fixture deriva da observação e reserva nativa integrais da falha; teste Rust antes reprova/depois passa e varredura de511budgets confere linhas/JSON/contagens.539Rust passam(8ignorados). Três processos finais main/chat/Chromium/CDP/SDK/Rust com objetivo2248bytes e página parcial passam preenchimento/recuperação/orientação/submissão/verificação, duas operações físicas e uma submissão, sem reduzir ferramentas ou ampliar7000bytes. Julgamentos/consentimento são fixtures, sem qualidade real/UI/release. Ver planner-control-budget-contract.md, docs/evidence/complete-agent-architecture/planner-control-budget/gap-resolution.json e selo final. A nota anterior sobre o caso longo reprovado é histórica; este gap está resolvido, não toda3.2. Linhas inteiras não garantem texto/documento completo; limites internos de detalhes dos controles permanecem.27/55;16/34/13;124/63,not-attested. Somente Qwen0.5B, sem download/conta/commit/publicação; rehash não renova provas históricas.


### partial-observation-flow — fechamento comportamental de3.2;7.1 parcial

A revisão closure-review.json cobre cada cláusula de3.2: objetivo/expectativa/histórico preservados sob limites, seleção sanitizada, consulta adicional e fonte parcial sem falsa ausência. Nove processos atuais(3por iframe inacessível/virtualização real4de100/texto limitado) mantêm dois ACKs uncertain, uma leitura e deduplicação; política DecisionGate real permanece consultiva mesmo com score1simulado. Cancelamento após ACK encerra Cancelled/step0 sem planejar/input/scroll/imagem. Dois testes TS e uma execução nativa antes revelam entrada de planejamento após cancelamento; guardas síncronos corrigem, sem fechar toda7.1. Campos Rust recalculam cobertura no orçamento final; demais candidatos encurtados têm TRUNCATED e controles declaram detalhes limitados. Regressão atual10consultas/citações, transporte tardio e3main longos passam. Ver partial-observation-flow-contract.md e docs/evidence/complete-agent-architecture/partial-observation-flow.28/55;17/33/13;124/63,not-attested. A origem unify-agent-verification-and-recovery:4.1 fica implementada no comportamento, sem promover qualidade real9.4–9.6, UI ou release. Histórico anterior não é renovado por rehash; somente Qwen0.5B, sem downloads/conta/commit/publicação.


## capture-monotonic-deadline — 3.3 parcial

Prazo monotônico em BoundedCapture recusa admissão/continuação/publicação quando o timer ainda não executou. Cinco regressões antes/depois e três processos Chromium com bloqueio explícito do host verificam rejeição do frame vencido e captura nova após settlement. Regressão nativa BrowserManager mantém limites/overlays/pixels/navegação/desconexão; sRGB é configuração da fixture. Prazo diferido após escolha humana e propriedade até recibos reais preservados. Ver capture-monotonic-deadline-contract.md e docs/evidence/complete-agent-architecture/capture-monotonic-deadline. Não atesta driver interrompido, UI/modelos reais nem fecha3.3.28/55;27abertas;17/33/13;124/63;not-attested. Provas históricas preservadas, sem renovação por rehash.


## layout-stability-measurement — 3.3 parcial

O waiter anterior contava frames e aceitava geometria continuamente móvel. Probe nativo negativo preservado. Agora lê viewport/scroll/identidade/retângulos em AgentWorld, exige três intervalos iguais e recusa amostra>2048, prazo, escopo ou transporte inválidos. Gate monotônico mantém propriedade até recibo.22testes novos (15script/7manager),84direcionados, matriz nativa de7casos por processo. Fixture declara pump de composição por leituras nativas; produto não ganha screenshots. Ver layout-stability-measurement-contract.md e docs/evidence/complete-agent-architecture/layout-stability-measurement. Sem promoção de tarefa/classificação/aceite, sem renovar provas históricas:28/55;27abertas;17/33/13;124/63;not-attested.


## stabilization-cancellation — 3.3/7.1 parciais

AbortSignal chega do controller da tarefa à prontidão pré-ação e espera pós-ação; guarda antes de nova aquisição. Waiter composto recusa sinal já abortado, responde ao cancelamento e bloqueia fases tardias; prazo monotônico também recusa layout vencido sem depender do timer. Layout conserva propriedade até recibo. Nove testes novos e três processos Chromium atuais; negativo anterior aguardava2s apesar de abort100ms. Rede/DOM já enviados ainda mantêm seus prazos, não há prova de interrupção física/liberação imediata universal. Ver stabilization-cancellation-contract.md e docs/evidence/complete-agent-architecture/stabilization-cancellation. Sem promoção de tarefa/classificação/aceite:28/55;27abertas;17/33/13;124/63;not-attested.


## network-idle-cleanup — 3.3/4.7/7.1 parciais

Waiter agora usa cliente CDP admitido e requestIds, limite4096/1024, sem duplicarredirect nem liberar pedido por evento desconhecido. Abort/erro/prazo/documento desconectam somente inscrições próprias e timer; enable nativo permanece com proprietário até recibo real. Sinal composto alcança a rede.14testes novos/76direcionados e três processos Chromium/CDP/HTTP atuais, com negativo preservado. Network global e pedidos da página não são desligados; DOM em voo continua exigindo limpeza própria. Ver network-idle-cleanup-contract.md e docs/evidence/complete-agent-architecture/network-idle-cleanup.28/55;27abertas;17/33/13;124/63;not-attested; sem promoção ou renovação histórica por rehash.


## dom-observer-cleanup — 3.3/4.7/7.1 parciais

Observador DOM agora em AgentWorld original com registro limitado, piso de geração e retire idempotente. Saídas desconectam e limpam dois timers; cancelamento chega da espera composta e propriedade permanece até recibo/cleanup. Begin tardio não reinstala; retire antigo preserva novo.15testes novos/77direcionados e três processos Chromium atuais com6observadores nativos criados/desconectados por rodada, zero ativos/fila ao final; spoof main-world zerochamadas. Negativo anterior declara silêncio falso sob DOM realdinâmico e construtor adulterado, sem afirmar falha do objetivo completo. Ver dom-observer-cleanup-contract.md e docs/evidence/complete-agent-architecture/dom-observer-cleanup. Perda permanente de contexto/transporte e lifecycle global permanecem abertos,28/55;27abertas;17/33/13;124/63;not-attested;sem promoção ou renovação histórica.


## layout-wait-cleanup — 3.3/4.7/7.1 parciais

Layout cancela RAF/timer via geração aposentada em registro privado; callback tardio não revive e retire antigo preserva novo. DOM/layout compartilham kernel host waitInAgentDocument, mantendo gates/registros separados.5testes novos/97direcionados; negativo nativo com1RAF/1timer apósabort; três processos atuais encerram com0frames/0timers/0pending. Fixture de composição/recibo retido explícita; builder sem consumidor retirado. Ver layout-wait-cleanup-contract.md e docs/evidence/complete-agent-architecture/layout-wait-cleanup. Transporte perdido/lifecycle integral permanecem abertos;28/55,27abertas;17/33/13;124/63;not-attested;sem promoção ou renovação histórica.


## renderer-wait-detach — 3.3/4.7/7.1 parciais

Callbacks privados aposentados antes do detach/retarget no transporte original, agregados à preparação limitada250ms; detour de perfil também solicita limpeza. Guarda por revisão bloqueia DOM/layout/screenshot durante transição, e finally antigo não limpa guarda nova. Dois testes novos/113direcionados; negativo nativo deixa1RAF/3timers/1observador sem retornar; três finais*3transições medem0/0/0 no original, nova página intacta e nova leitura apóssettlement. Telemetria numérica/recibo/compositor da fixture explícitos. Falha inicial de edição sintática e positivos intermediários preservados, não contados finais. Ver renderer-wait-detach-contract.md e docs/evidence/complete-agent-architecture/renderer-wait-detach. Transporte perdido/universal lifecycle continuam abertos;28/55,27abertas;17/33/13;124/63;not-attested.


### Captura e estabilização — fechamento3.3

Captura antes/depois, ausência explícita de frame, overlays próprios, geração/escopo, estabilização limitada e cancelamento conferidos em capture-stabilization-closure-review.md e visual-frame-flow/closure-review.json. Grounding propaga limites de captura e verifica PNG/conteúdo UTF8 antes do modelo. Nove processos Chromium/runtime/SDK/Rust/HTTP com frames originais e respostas controladas; três capturas e três ensaios de geometria finais. Tentativas anteriores inválidas preservadas e excluídas dos positivos.29/55,26abertas;18implementadas/32parciais/13sem prova. Somente origem unify:3.2 promovida;:3.4/4.7/5.2/7.1/9/10/11 continuam pelos critérios restantes. Aceite not-attested; somente Qwen0.5B, comparação alternativa recusada. Atualização de inventário não renova provas históricas.


### Grounding e estado de entrada — 3.4 parcial

Grafo privado agora vincula estado numérico de visibilidade, recepção do ponteiro, opacidade, habilitação/readonly e empilhamento ao frame original. Oito cliques no receptor de fundo reproduzidos no candidato anterior; outros três negativos conservavam indevidamente a referência mas já eram barrados na guarda de receptor. Ver grounding-input-state-contract.md e evidências grounding-input-state. Sem retorno de texto/valor/CSS bruto; sem mudança de alvo ou fallback. Matriz integral de3.4, equivalência visual universal, qualidade e distribuição continuam pendentes.29/55 e18/32/13 preservados; not-attested, somenteQwen0.5B.


### Apresentação computada na origem do grounding — 3.4 parcial

Ver grounding-style-state-contract.md e evidências grounding-style-state. Comparação privada de propriedades CSS computadas e pseudo-elementos gera somente revisões numéricas monotônicas; cache fraco limitado, excesso recusa, sem exportar CSS bruto. Cinco cliques incorretos adicionais reproduzidos no código anterior; três processos*18casos e três regressões runtime/SDK/Rust/HTTP com respostas controladas.13novos testes. Matriz integral3.4, pixels/canvas/handlers, qualidade real e recursos/distribuição continuam pendentes.29/55 e18/32/13 preservados;not-attested;somenteQwen0.5B. Inventário atualizado não renova provas históricas.


### Marcas DOM vinculadas à revisão de escopo — 3.4 parcial

Ver observed-scope-lineage-contract.md e evidências observed-scope-lineage. Cinco comandos antigos e três respostas tardias reproduzidos após detour de perfil/aba; coleção e leitores agora recusam revisão original retirada e exigem observação nova. Três processos*8casos com positivos de reobservação e matrizes nativas de texto/select/teclado.12novos testes;identidade válida e chamada efetiva do cursor exigidas na fixture de coleção tardia. Sem promoção de tarefa/origem:29/55,18/32/13,not-attested;somenteQwen0.5B. Matriz integral3.4/intervenção/qualidade/recursos/distribuição permanecem. Rehash não renova provas históricas.


### Controle independente dentro do alvo observado — 3.4 parcial

Ver nested-target-actionability-contract.md e evidências nested-target-actionability. Oito cliques em controles filhos reproduzidos antes; o caminho composto agora recusa controles independentes e admite decoração. Uma recusa indevida de campo dentro de Shadow na primeira versão foi detectada pelo smoke de texto e corrigida antes dos ensaios finais; snapshots/reprovação preservados. Três processos finais*11casos,56casos de texto/select/teclado e regressões mundo isolado/main/chat/SDK/Rust, modelos/consentimento simulados; flags de fixture oculta explícitas.13novos testes.29/55 e18/32/13 preservados;not-attested;somenteQwen0.5B. Matriz integral3.4, handlers/pixels não observáveis, qualidade, recursos e distribuição permanecem abertos; atualização de inventário não renova prova histórica.


### Validação de alvos — fechamento3.4

Ver actionability-closure-review.md e actionability-closure/closure-review.json: todos os critérios originais são mapeados à implementação e provas atuais. Três rodadas de AX/scope/nested/pointer/grounding/text/select/keyboard,24processos/411casos nativos; novo ensaio AX prova unicidade/recusa de ambiguidade/ausência com coordenadas de decoy. Nenhuma fonte de produto TS/compilado/binário mudou desde nested-target-actionability. Somente3.4concluída:30/55,25abertas;63origens/124cenários e classificação18/32/13preservadas. Aceite not-attested; efeitos/semântica/modelos reais, intervenção, UI/E2E, recursos e distribuição continuam pelos respectivos critérios. Provas históricas não são renovadas por rehash;somenteQwen0.5B.


### Ocorrências de query e nomes privados — 2.6 parcial

Ver duplicate-query-privacy-contract.md e evidências duplicate-query-privacy. Sanitizador deixa de reler sempre o primeiro valor e passa a sanitizar cada par nome/valor, preservando multiplicidade/ordem e URL pública exata. Dois vazamentos sintéticos reproduzidos com compilado anterior selecionado explicitamente: payload sanitizado e gate de URLcopy; três ensaios atuais*3casos com destinos de modelo/clipboard simulados em memória, sem uso do OS/provider.8novos testes,7falham antes/119targeted passam depois;regressão main/chat/SDK/Rust com respostas controladas e flags da fixture oculta. Sem promoção de2.6/origem:30/55,18/32/13,not-attested;demais fronteiras/codificações/handlers/retenção continuam;somenteQwen0.5B. Rehash não renova prova histórica.


### URLs com percent-encoding em camadas — 2.6 parcial

Ver encoded-url-privacy-contract.md e evidências encoded-url-privacy. Cinco vazamentos recuperáveis reproduzidos no sanitizador compilado anterior; observação nativa/localloopback com destinos de modelo/clipboard em memória. Inspeção por componente até oito camadas, nomes credenciais/form-spaces, escapes malformados adjacentes, HTTP maiúsculo e URL inválida; camada opaca além do teto redigida sem afirmar presença de segredo. URL pública não é normalizada nem visão decodificada vira destino.16novos testes,15reprovam antes/135targeted passam;três processos*9casos e regressão main/chat/SDK/Rust controlada.2.6continua aberta;30/55 e18/32/13,not-attested;somenteQwen0.5B. Nenhuma promessa de transformar todo encoding/cifra ou interceptar toda rede/handler. Rehash não renova prova histórica.


### Placeholders no destino nativo — 2.6 parcial

Ver native-destination-placeholders-contract.md e evidências native-destination-placeholders. Rust classifica URI original+oito camadas sem reescrever destino; navigate redigido, referências privadas em URI e opacidade além do teto são recusados; link redigido exige ask mesmo sob allow genérico. Seis propostas indevidas admitidas no binário anterior; três rodadas SDK/Rust*9casos atuais, planejador/observação controlados, zero ações browser. Controle literal suspenso anterior separado das cinco recusas novas.4testes Rust novos,3reprovam antes/14direcionados passam;545Rust/8ignorados e release reconstruído. Regressão main/chat/Chromium controlada passa.30/55 e18/32/13 preservados;2.6aberta,not-attested;somenteQwen0.5B. Inventário não renova prova histórica e o novo binário exige prova própria.


### Retenção de campos sensíveis observados — 2.6 parcial

Ver observed-field-retention-contract.md e evidências observed-field-retention. Valores de campos/marcas sensíveis, inclusive type=text, agora continuam protegidos após desaparecerem e na próxima tarefa da mesma view, sem criar referência executável. Registro128valores/4096bytes e normalização; excesso bloqueia, destruição limpa. Três vazamentos reproduzidos no compilado anterior isolado; três processos Chromium*4casos atuais com gates de URLcopy/pageexport e sink de contexto em memória, sem entrega OS/provider.10testes novos,9reprovam antes/190direcionados passam.30/55 e18/32/13 preservados;2.6aberta/not-attested;somenteQwen0.5B. Rust/binário anterior inalterados, inventário não renova prova histórica.


### Navegação host com finalidade pública — 2.6 parcial

Ver host-navigation-privacy-contract.md e evidências host-navigation-privacy. Guarda compartilhada navigate/tab_create antes de consentimento e reconferida no resolveCommand; valores protegidos/credenciais/placeholder e opacidade recusados sem reescrever URI. sanitizeObserved também recusa após overflow local sem view.13testes novos,12reprovam antes; task loop comprova zero execução/consentimento e descarte na tarefa correta. Três chegadas indevidas ao servidor na classe compilada anterior isolada; três processos atuais*4casos com ActionAgent/CDP/HTTP reais e scope/consentimento de fixture. Teste não inclui Rust/planner; não é replay do produto inteiro.30/55 e18/32/13 preservados;2.6aberta/not-attested;somenteQwen0.5B. Inventário não renova prova histórica.


### Conferência não bloqueante do arquivo exportado — 2.6/4.7/8.2 parciais

Ver export-readback-nonblocking-contract.md e evidências export-readback-nonblocking. Abertura pós-commit agora O_NONBLOCK/O_NOFOLLOW; FIFO sem escritor alcança recusa de tipo regular, preservando committed:true/destino e limpando staging próprio. Subprocesso anterior permanece vivo com open pendente/flag ausente e é encerrado pelo pai somente após observação, sem chamar timeout de cancelamento do produto. Três rodadas atuais*4modos reais POSIX passam; teste FIFO novo/68direcionados. Serviços compartilhados atuais:5casos PDF e6página com captura/artefatos reais e picker de fixture. Não atesta OS chooser/modelo/chat/distribuição ou todoI/O.30/55 e18/32/13 preservados;not-attested;somenteQwen0.5B. Inventário não renova prova histórica.


### Laya ONNX instalado através das transições de painel — 4.7 parcial

Ver laya-panel-residency-native-contract.md e evidências laya-panel-residency-native. Três processos Electron/preload/IPC/registry/SDK/Rust/Qwen reais, cada um com4chamadas Laya ONNX reais antes/depois de close/crash/último dono/registry/unload forçado. Pins dos5artefatos e ONNX1.30.0 conferidos antes/depois; zero requests de download/proxy. Golden pública conhecida, shell/wiring controlados, sem qualidade/holdout/UI principal/RSS/distribuição. Subcritério de residência agora tem prova real neste host;4.7segue aberta, inclusive recv sem prazo/canal Laya sem capacidade explícita e matriz integral de buffers/workers. Produção/binary intactos;30/55,18/32/13,not-attested;somenteQwen0.5B. Inventário não renova provas históricas.


### Espera/admissão/cancelamento do Laya — 4.7 parcial

Ver laya-bounded-decision-contract.md e evidências laya-bounded-decision. Canal1 e lease mantida pelo worker; espera30s/poll20ms e cancelamento correlacionado não liberam inferência ainda ativa nem aceitam resposta tardia. Nova capability negociada, AbortSignal/TimeoutError preservados e SDK reconhece família terminal Laya sem promover conteúdo.9testes Rust novos/7TSnovos; falhas intermediárias SDK e helper temporário isolado preservadas/corrigidas. Novo binário exige prova própria: três cancelamentos ONNX reais com busy/reuso/shutdown e três rodadas reais de residência, mais chat controlado. Não interrompe kernel ONNX nem fecha matriz integral4.7/recursos/distribuição.30/55 e18/32/13 preservados;not-attested;somenteQwen0.5B. Inventário não renova provas históricas.


### Término cooperativo ONNX por operação — 4.7 parcial

Ver laya-ort-termination-contract.md e evidências laya-ort-termination. RunOptions novo ligado ao RunControl; prazo/cancel/shutdown sinalizam terminate fora do mutex, sem liberar lease antes do retorno. Guard remove callback e opção antiga não afeta execução nova; erro de término conserva posse.4novos testes Rust e teste nativo explícito com erro ORT + mesma sessão reutilizada em3processos otimizados;3integrações SDK e3residências reais, mais chat controlado no novo candidato. Default558passagens/9ignorados separado do teste nativo explicitamente executado; golden não é holdout/qualidade/RSS/distribuição.30/55 e18/32/13 preservados;4.7aberta/not-attested;somenteQwen0.5B. Inventário não renova prova histórica.


### Contexto cancelado ainda na fila de raciocínio — 4.7 parcial

Ver queued-reasoning-retirement-contract.md e evidências queued-reasoning-retirement. Snapshot de mensagens/schema retirado no cancelamento anterior ao despacho; listeners removidos imediatamente, barreira e contador continuam limitando marcadores aposentados até drenar. Dois schemas retidos reproduzidos nos bytes compilados anteriores; três processos V8 com GC real e SDK controlado exigem retenção antes/coleta depois, zero RPC cancelado e reuso. Um teste novo confere listeners/teto sem acumular marcadores ilimitados. Não mede RSS/inferência real/Windows/imagens nem fecha4.7.30/55,18/32/13,124cenários/63origens,not-attested;somenteQwen0.5B. Binário Rust inalterado; inventário não renova prova histórica.

Regressão deste incremento: Electron/host chat/SDK/Rust/Qwen0.5B real em um processo, startup compartilhado e cancelamento do último dono, sem cleanup emergencial; shell/intent controlados, sem qualidade holdout/UI principal.4155TS/220arquivos,49direcionados,typecheck/lintdirecionado passam. Rust558/9ignorados herdados pelo mesmo binário/source, não repetidos.


### Job Object atômico para worker Windows — 4.7 parcial

Ver windows-worker-jobs-contract.md e evidências windows-worker-jobs. WorkerCommand fixa stdio/edições de ambiente; Unix preserva grupo próprio. Windows cria job KILL_ON_JOB_CLOSE não herdável e associa antes da execução, herdando somente stdio; stop/poll exigem job vazio e líder terminado, preservam código e não confirmam timeout. UTF16/quoting/ambiente limitados e remoção case-insensitive de credenciais.5testes portáveis novos;5Windows nativos preparados mas não executados, mais fixture de subprocesso ignorada. Check de tipos GNU/MSVC usa módulos reais com toolchain oficial temporária, sem stubs/nativa Windows/workspace completo. Lock muda somente a aresta direta windows-sys0.61.2 já fixado.30/55,18/32/13,124cenários/63origens,not-attested;Qwen0.5B. Binário macOS reconstruído requer provas próprias. Não promove4.7/10.3 nem renova provas históricas.

Provas finais neste incremento:563Rust/9ignorados no macOS; três processos de11testes de codificação/grupo Unix e três processos Electron/chat/SDK/Rust/Qwen0.5B no novo binário, todos sem cleanup emergencial. SHA dos pesos/runtime/binários conferidos antes/depois; nenhum download de modelo. Cross-check GNU/MSVC final passou; componentes oficiais temporários foram conferidos novamente e removidos após processos terminais. TS e compilados JS permanecem idênticos ao predecessor4155/220, cujos testes não são renovados aqui. A primeira admissão do novo produtor recusou um hash digitado incorretamente no script; o catálogo TS/Rust e pesos instalados coincidiam e não mudaram, e nenhum processo nativo havia iniciado. Erro/rascunho preservados; correção limitada ao produtor.


### Expectativa após sanitização, sem corte silencioso — 5.1 parcial

Ver bounded-effect-expectation-contract.md e evidências bounded-effect-expectation. Parser valida a expectativa sanitizada completa dentro de160escalares, retira placeholders do filtro lexical e conta termos únicos; texto aceito é idêntico na ação/expectativa. Cinco propostas inválidas antes admitidas reproduzidas; três processos SDK/Rust*8casos, cinco recusas antes de enqueue/Suspended sem ajuda e três positivos incluindo160escalares com emoji.8testes novos/571Rust/9ignorados; roundtrip24operações e main/chat/Chromium atuais passam com semântica/consentimento simulados. Regressão inicial de contexto corrigida encurtando instrução, sem relaxar critério; falha inicial de renderer oculto preservada, final com flags estabelecidas explícitas. Filtro lexical não comprova semântica contextual/tautologias gerais;5.1permanece aberta.30/55,18/32/13,124cenários/63origens,not-attested;Qwen0.5B. Novo binário tem provas próprias; TS/JS iguais ao predecessor4155/220, não repetidos; inventário não renova prova histórica.


### Revisão semântica de expectativa: Qwen0.5B real reprovado — 5.1/9.4 parciais

Ver expectation-review-evaluation-contract.md e expectation-review-evaluation/aggregate.json.12casos textuais sintéticos novos/2prompts congelados antes da execução,3processos SDK/Rust/llama reais,72inferências.24/72corretas e24valid incorretos, todos com razão consistente; direct15/36 e6falsos,questions9/36 e18falsos. Rodadas determinísticas repetem erros; não são72casos únicos nem páginas/browser holdout. Gate de qualidade reprovado; novo revisor não integrado, fontes/compilados de produto intactos. Pesos/runtime/inputs conferidos antes/depois, zero downloads/proxy, saída normal e remoção de dados próprios. Semântica5.1 e qualidade9.4 seguem abertas; não trocar Qwen nem promover mock/schema/latência de componente a aceite.30/55,18/32/13,124cenários/63origens,not-attested. Inventário não renova prova histórica.


### Quietude e marcador de ponteiro em tempo monotônico — 7.1 parcial

Ver monotonic-human-quiet-contract.md e evidências monotonic-human-quiet. Main conserva epoch lastAt e exporta idleForMs transitório; helper monotônico cobre espera/UI/transições e fallback legacy conservador. Marcador próprio do ponteiro expira por performance.now, preservando matching/consumo/cleanup. Dois erros de quietude e dois de marcador reproduzidos nos compilados anteriores, com normal positivo; três processos Electron finais*5casos passam. Input, clock e foco/oclusão são fixtures; export de teste chama função privada compilada sem mudar corpo; não executa task/Rust/modelo nesse produtor.12testes novos e376dirigidos passam; tipo/lint sem erros,8avisos antigos de diretiva. Mesmo task no teste de retomada com sidecar/modelos/executor simulados.7.1/8.3/9.3 seguem abertas; não comprova matriz integral/foco/OS/modelo/renderer padrão/distribuição.30/55,18/32/13,124cenários/63origens,not-attested;Qwen0.5B. Inventário não renova prova histórica.

Validação final deste incremento:4167testes TS em221arquivos e376dirigidos; typecheck passa e lint dos arquivos alterados termina com0erros/8avisos de diretivas já presentes, conferidos no snapshot anterior de tabs. Regressão main/chat/Chromium/runtime/SDK/Rust atual passa com replaceText/clickId e duas avaliações de efeito, usando planejador/revisor/orientação/consentimento simulados e flags declaradas de renderer oculto. Seu pai removeu apenas o diretório temporário próprio após término e lsof sem handles. Rust/binário permanecem os mesmos571/9ignorados herdados; não foram repetidos nem se promove qualidade real/UI padrão/distribuição.


### Intervenção na interface principal da janela — 7.1 parcial

Ver window-chrome-intervention-contract.md e evidências window-chrome-intervention. Coletor nativo único por owner invalida abas da mesma janela/perfil/partição. Holds limitados compartilhados entre página/interface, release cruzado com quietude monotônica, limpeza por source em crash/destruição/transferência e reset desconhecido no blur da janela; sem consumir atalhos ou impor foco. Snapshot não exporta identidades de input. Baseline reproduziu ausência de invalidação/holds/releases; casos de isolamento privado e ponteiro CDP próprio são controles. Primeira versão teve exceção na limpeza de view destruída, preservada/excluída das rodadas finais; id capturado em vida e produtor passa a registrar uncaught/exit1. Checks/resultados terminais e hashes no validation.json; fixtures de input/foco/renderers ocultos não provam operador OS/manual/modelo real ou matriz integral.7.1/8.3/9.3 abertas,30/55,18/32/13,124cenários/63origens,not-attested;somenteQwen0.5B. Rust/modelos inalterados; inventário não renova prova histórica.

Validação final deste incremento:4175testes TS/222arquivos,43casos de input atuais e401de regressão anteriores; typecheck/build passam, lint0erros/8avisos de diretivas herdadas. Três processos Electron finais*8casos terminam com0; main/chat/Chromium/runtime/SDK/Rust executa replaceText/clickId e duas avaliações controladas, sem erros de fixture. Pai confere término/lsof e remove somente caches próprios. Primeira suíte com6falhas e primeiro erro de limpeza preservados, corrigidos e excluídos do aceite final. Rust571/9ignorados e binário inalterados, herdados e não repetidos;7.1 continua parcial,30/55,not-attested.


### Matriz de intervenção e blur de view retirada — 7.1 parcial

Ver human-intervention-stage-matrix-contract.md e evidências human-intervention-stage-matrix. Input/blur usam referências capturadas em vida; corrigida exceção real no encerramento de página focada. Um teste novo e4176TS/222arquivos passam;44dirigidos,typecheck/build,lint0erros/8avisos herdados. Comparação do probe separa identidade de atividade de idleForMs crescente.17modos*3processos main/Chromium/SDK/Rust/SQLite passam,12com escopos sintéticos e39com tarefa de chat/modelos controlados. Mais3processos CUA nativos, H1734/1754/1798ms sem planejamento no hold/quietude, clique público entrega na mesma tarefa com zero ações automatizadas e ACK durável; conclusão AX conferida e saída normal. Falha cua-1 após espera longa/bloqueio do Mac e timeouts permanece aberta, sem diagnóstico causal ou falso sucesso; rodadas novas não a anulam. Primeira exceção de blur dispensada por operador fica excluída apesar do passed no relatório.7.1/8.3/9.3 abertas;30/55,18/32/13,124cenários/63origens,not-attested. SomenteQwen0.5B;Rust571/9ignorados herdados para mesmos fontes/binário. Inventário não renova provas históricas.


### Admissão de planejamento e controles de espera prolongada — 7.1 parcial

Ver prolonged-planning-intervention-contract.md e evidências prolonged-planning-intervention. Checagem síncrona de aba/atividade/hold/escopo antes do SDK, compartilhada com monitor, evita pedido obsoleto durante preparação.3negativos anteriores chamavam indevidamente o SDK;3positivos atuais reobservam e mantêm a mesma tarefa sem chamada/ação/ajuda. Main real com breakpoint de input nativo confirma que o primeiro pedido usa geração posterior e orçamento anterior0.18processos finais/6modos*3, todos exit0/cleanup normal, incluem140s antes da intervenção e12s após retomar; streams atuais são conferidos individualmente, timeout real85s e entrega humana com zero ações automatizadas/orçamento preservado. Controles90s e140s anteriores também passaram; não reproduziram a falha CUA nem provam sua causa.4179TS/222arquivos,build/typecheck/lint0erros/0avisos. Primeiro erro do probe sobre orçamento>0 preservado; critério correto exige0 antes do SDK. Contraexemplo de bloqueio do Mac e alterações DOM sem input/navegação continuam sem prova integral;7.1/8.3/9.3 abertas.30/55,18/32/13,124cenários/63origens,not-attested;Qwen0.5B mantido. Rust571/9ignorados e binário iguais, herdados e não repetidos; inventário não renova prova histórica.


### planning-dom-intervention — 7.1 parcial

Monitor textual antes/durante/depois do planejamento cancela proposta obsoleta e reconcilia alteração desconhecida sem reset de orçamento; lease físico limita leituras pendentes e descarta resultado tardio.22novos testes e27processos nativos na matriz atual; modelos/consentimento/foco são fixtures. A suspensão pré-planner da primeira matriz e a falha CUA histórica continuam não esclarecidas, sem promoção de tarefa/origem/aceite. Ver `planning-dom-intervention-contract.md` e `docs/evidence/complete-agent-architecture/planning-dom-intervention/validation.json`.


### main-spec-reconciliation — 11.1 concluída

Nove deltas sincronizados semanticamente nas specs principais:38requisitos adicionados,12modificados e1retirado; dois novos Purpose completos. Requisitos/cenários não mencionados preservados e fusão idempotente. Opção WebSocket residual em main-process alinhada diretamente ao IPC aprovado. Conferência dos124WHEN/THEN e63critérios incorporados sem mudar checkboxes/classificações das origens ou arquivá-las.30specs echange passam em validação estrita.31/55tarefas,24abertas;18/32/13,not-attested. Ver main-spec-reconciliation-review.md e closure-review.json. Código/compilados/binário iguais ao selo planning-dom-intervention:4201TS/223arquivos anteriores ainda pertencem àquele candidato, sem execução repetida por edição documental.


### candidate-admission — 11.2 parcial

Admissão manual por candidato/relatórios com hashes e diagnóstico; sete gates e cobertura da matriz obrigatórios, sem publicação automática ou recompilação entre validação e admissão. Build/assinatura nativos e SBOM preservados, distribuições exatas congeladas.46testes e três rodadas CLI sintéticas conferem rejeições; não comprovam verdade dos relatórios ou execução do pipeline. Falta integrar/provar produtores confiáveis, negociação e rollback reais.11.2 permanece aberta;31/55,18/32/13,not-attested. Ver candidate-admission-contract.md e docs/agent-candidate-admission.md.


### candidate-provenance — 11.2 parcial

CLI exige proveniência GitHub de manifesto+bundle do workflow/revisão esperados, preserva diagnósticos e revalida todos os bytes depois da espera. Emissão do manifesto configurada nos três jobs, sem execução remota; nenhum bundle é assinado por mera presença.25novos testes e processos controlados de recusa/prazo/mutação passam; assinaturas e pacotes são fixtures. Produtores reais e validação real de atestação permanecem pendentes;31/55 e18/32/13 inalterados,not-attested. Ver candidate-provenance-contract.md e docs/evidence/complete-agent-architecture/candidate-provenance/validation.json. Disponibilidade confirmada pelo usuário: ainda não há hosts Windows x64/Linux x64 nem avaliador multimodal real autorizado. Continuar o trabalho no Mac; preservar os critérios externos como pendentes, sem substituir aceite real por simulação.


### sdk-wire-payload-retirement — 4.7 parcial

Retenção do objeto bruto em request pendente reproduzida com V8; somente limpar variáveis não bastou. Admissão síncrona separada da espera retira referências do SDK após handoff ao stream e conserva a promessa/ACK/correlação.3processos GC*4casos e3processos Qwen0.5B/ShowUI reais passam,988testes SDK incluindo5novos. Prova de alcançabilidade do objeto, não de strings/RSS/todos os buffers ou qualidade real.4.7 continua aberta;31/55,18/32/13,not-attested. Ver sdk-wire-payload-retirement-contract.md e docs/evidence/complete-agent-architecture/sdk-wire-payload-retirement/validation.json.


### completion-text-privacy — 2.6 e 5.4 parciais

Texto livre de avaliação agora é minimizado antes do RPC Rust/checkpoint. Resposta/citação que perde valor protegido não autoriza sucesso; explicação interna redigida preserva resposta pública válida. Controles cobrem enums, limites e marcador público literal. Corrigida também a referência diagnóstica de expectativa ausente em finish. Evidência adversarial reproduz o vazamento anterior; ensaios Electron/chat/Rust/SQLite/ACK usam modelos e páginas declaradamente simulados. Não comprovam síntese fundamentada nem qualidade Qwen real. 31/55, 18/32/13 e not-attested preservados; tarefas continuam abertas. Ver completion-text-privacy-contract.md e docs/evidence/complete-agent-architecture/completion-text-privacy/validation.json.


### local-completion-quote-budget — 5.3/5.4 parciais

Geração local limita quote a 512 caracteres para evitar repetição que consome a resposta/fechamento JSON, sem reduzir observação/leitura nem answer. Diagnóstico Qwen real reproduziu o esgotamento em contexto longo; a variante fechou JSON com o fato observado. Amostra isolada não comprova fundamentação semântica, desempenho ou qualidade geral. Controles curtos e variantes de prompt falharam e foram preservados; prompts experimentais não foram aplicados. Corpus conhecido repetido com runtime/modelo reais, mantendo os gates e previouslyExecutedCorpus=true. 31/55, 18/32/13 e not-attested preservados; nenhuma tarefa promovida. Ver local-completion-quote-budget-contract.md e o selo em docs/evidence/complete-agent-architecture/local-completion-quote-budget/validation.json.


### macos-packaged-agent-runtime — 10.2 concluída; 4.7 parcial

Retirado warmup ShowUI da abertura do painel, conforme visão sob demanda: a série anterior reprovou no terceiro ensaio e a pilha mostrou carga no actor Rust antes da classificação textual. A preparação visual por pedido real e seus controles de cancelamento permanecem. Novo bundle próprio; três processos/perfis aprovaram Qwen pelo main/chat renderizado e texto/grounding/Laya em owner componente com runtimes do mesmo pacote. Recursos, compilados e árvore inteira congelados; PATH restrito, exits=0, perfis removidos. Modelos reais, controles públicos conhecidos; qualidade geral e fluxo main visual não são atestados. A revisão fecha somente 10.2: 32/55, 23 abertas; 18/32/13 e not-attested preservados. Assinatura, instalação limpa, desempenho e outros alvos continuam pendentes. Ver macos-packaged-agent-runtime-review.md, on-demand-visual-preparation-contract.md e docs/evidence/complete-agent-architecture/macos-packaged-agent-runtime/validation.json.


### native-runtime-preflight — 10.1/11.2 parciais

Staging por diretório opcional, inspeção Mach-O/ELF/PE antes de publicar e no verificador do pacote; 92 binários reais dos três alvos conferidos por dados no Mac, sem executar estrangeiros ou substituir recursos ativos. ONNX/llama Windows requerem cinco DLLs C++ ausentes; o pacote agora é recusado nessa condição e em arquitetura inválida. Controle negativo usa runtimes reais com cabeçalho sidecar sintético, sem aceite Windows; bundle Mac real passa. Faltam provisão C++ com versão/hash/licença, closure/loader nativos e transação/rollback completos. 32/55,18/32/13 e not-attested preservados; nenhuma tarefa promovida. Ver native-runtime-preflight-contract.md e docs/evidence/complete-agent-architecture/native-runtime-preflight/validation.json.


### runtime-staging-transaction — 10.1 parcial

Publisher compartilhado preserva a versão anterior durante preparação e faz rollback quando a ativação falha. Falha de restauração/limpeza retém backup e lease; concorrência cooperativa exclui outro processo sem apagar lease estrangeiro. Antes/depois no CLI ONNX real com falha rename controlada reproduziu destino anterior ausente e posterior restauração integral. Dois ciclos reais dos dois stagers Mac passaram, sem alterar recursos ativos. Doze testes cobrem falhas/posse/concorrência. Não é troca sem janela, recovery automático ou crash-consistency/loader nativo de outros SOs. 10.1 continua aberta;32/55,18/32/13,not-attested. Ver runtime-staging-transaction-contract.md e docs/evidence/complete-agent-architecture/runtime-staging-transaction/validation.json.
