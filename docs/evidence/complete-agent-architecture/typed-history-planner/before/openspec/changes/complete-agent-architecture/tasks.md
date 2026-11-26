## Fila única e estado

33/55 tarefas concluídas,22 abertas; nove deltas,124 cenários congelados e63 critérios de origem. A classificação registrada é21 implementados/29 parciais/13 sem prova; aceite `not-attested`. IDs, descrições e critérios abaixo são preservados; checkboxes avançam somente com prova de conclusão. Uma tarefa aberta pode ter muitos incrementos entregues: retomar pelo critério ainda ausente, usando `design.md`, `implementation-evidence.md`, `traceability.md` e relatórios do candidato.

## Sequência de execução e dependências

| Ordem | Tarefas proprietárias | Próximo resultado verificável |
| --- | --- | --- |
| 1 | 2.6,4.7 | Completar fronteiras de dados; provar aquisição/cancelamento, alvos e escopos atuais. Preservar3.1–3.4/4.1–4.6 e as consultas de contexto concluídas. |
| 2 | 5.1–5.4; regressões6.1–6.5 | Completar expectativa, efeito/impacto e entrega independente; produzir resposta sustentada em fontes quando solicitada. Diagnosticar reprovações locais com critérios preservados, em conjunto com9.2/9.4. |
| 3 | 7.1; regressões8.3 | Completar intervenção; preservar os estados de UI concluídos em8.3; preservar retomada após reinício concluída em7.4; preservar dados removidos/privado em memória conforme7.5 concluída; provar lifecycle/falhas, UI e diagnóstico sanitizado. Reutilizar memória e journal concluídos, sem replay incerto. |
| 4 | 8.2; regressões8.3; interfaces2.6/5/7 | Completar entregas OS/arquivo/PDF/clipboard/share e fechamento terminal com avaliação e continuação; conferir veto/cancelamento/quit/renderer ausente. Main mantém fechamento físico padrão desabilitado até satisfazer critérios de habilitação. |
| 5 | 9.2–9.6 | Completar fixtures e E2E pela entrada real de chat; executar ao menos três rodadas independentes por cenário crítico/configuração aplicável. Separar fixture, modelo real e provider real autorizado; preservar falhas e não executados. |
| 6 | 10.1–10.8 | Fixar runtimes/licenças/hashes e provar inferência, assinatura, instalação/upgrade/rollback e recursos nativamente em macOS arm64, Windows x64 e Linux x64; budgets derivados de baseline real. |
| 7 | 11.2–11.3 | Reconciliar origens/specs uma vez, conferir resíduos legados e integrar gates do mesmo candidato; entregar relatório final e manter a change aberta enquanto faltar critério obrigatório. |

A sequência respeita dependências entre os incrementos aplicáveis. Fixtures acompanham cada entrega; preparar runners, manifestos e recursos de validação pode avançar independentemente. A falta de recurso externo mantém seu gate pendente e permite avançar outras frentes. Não há autorização implícita de nova instalação de modelos, uso de contas, compra de certificados ou publicação.

Cada sessão deve recortar um critério verificável de uma tarefa aberta, conferir o código e a prova já existentes, implementar o restante e registrar o resultado no ledger. Só marcar a tarefa quando todos os seus critérios estiverem demonstrados. Nenhuma nota histórica cria outra fila ou substitui os critérios completos abaixo.

## 1. Baseline, propriedade e pré-requisitos

- [x] 1.1 Revalidar inventário do caminho ativo, contratos e evidências da baseline `e312355`, classificando cada item transferido como implementado/parcial/sem prova; atualizar `traceability.md` com requisito → proprietário → cenário → evidência, sem refazer a limpeza concluída.
- [x] 1.2 Consolidar contratos Rust/TypeScript de tarefa, revisão, expectativa, operação, efeito/impacto, entrega, recuperação, próximo requisito e capacidades; verificar round-trip, campos desconhecidos, capacidade ausente, resposta obsoleta e rejeição segura sem retorno ao loop legado.
- [x] 1.3 Registrar os gates compartilhados de isolamento/perfil/lifecycle/dependências/release e os meios necessários para avaliações nativas/reais; verificar proprietários, estado e evidência atuais, sem marcar gate externo ausente como concluído ou duplicar roadmap browser-only.

## 2. Segurança, privacidade e autorização

- [x] 2.1 Propagar `allowRemoteScreenshotAnalysis` por perfil da entrada real de chat ao runtime e contrato de avaliação; verificar padrão desativado e ausência de envio remoto com preferência falsa em teste que entra pelo chat.
- [x] 2.2 Aplicar autorização de egress antes do transporte no provider Rust, classificando execução local/remota inclusive Ollama e destinos desconhecidos; verificar corpo recebido em servidor de teste, minimização de contexto e nenhum bypass por nome do provider.
- [x] 2.3 Invalidar autorização de exposição ao trocar endpoint/provider, origem ou revogar preferência e cancelar chamadas em voo quando possível; verificar nenhum novo envio e descarte de avaliação tardia incompatível, sem alegar reversão de dados já transmitidos.
- [x] 2.4 Completar classificação contextual Rust por efeito, objetivo, formulário/destino e dados, preservando deny → allow → ask; verificar compra/exclusão/envio por botão genérico e Enter, busca legítima e “Passagens” sem falso risco de senha, com negativa impedindo despacho.
- [x] 2.5 Separar instrução autorizada de conteúdo não confiável em observações, mensagens e resultados de ferramentas; verificar tentativas de mudança de objetivo em DOM, rótulos e imagem sem promover instruções de página a comandos do usuário.
- [ ] 2.6 Aplicar guardas de finalidade/destino e minimização nas fronteiras de navegação, formulário, clipboard, arquivo e compartilhamento; verificar exfiltração adversarial, dado sensível sem type=password e ausência de segredos em prompts/logs/artefatos exportados.

## 3. Observação e alvos atuais

- [x] 3.1 Integrar a representação rica de conteúdo/regiões/controles/AX/layout ao caminho real de `runBrowserTask`, com proveniência comum; verificar documento completo, estado SPA, controles sem semântica padrão, perfil e aba corretos sem screenshot obrigatório.
- [x] 3.2 Substituir recortes silenciosos por seleção contextual e consulta adicional de região/trecho/tabela, preservando objetivo e resultados; verificar informação fora do recorte inicial, virtualização/iframe inacessível e truncamento declarado sem falsa ausência.
- [x] 3.3 Completar captura antes/depois com overlays removidos, geração coerente, declaração de frame ausente e estabilização limitada; verificar navegação/intervenção durante captura, página continuamente dinâmica, limites de bytes/dimensões e liberação no cancelamento.
- [x] 3.4 Conferir actionability, unicidade, geração e compatibilidade imediatamente antes do despacho; verificar alvo coberto/substituído, readonly, coordenadas obsoletas e mudança de aba sem clicar outro controle ou inventar fallback.

## 4. Modelos, triagem e transporte multimodal

- [x] 4.1 Resolver e registrar capacidade efetiva por modelo/endpoint/papel (texto, grounding, imagem, raciocínio visual), disponibilidade e autorização; verificar modelo textual, modelo sem raciocínio adequado, endpoint local e remoto sem inferir capacidade só pelo nome.
- [x] 4.2 Completar a triagem com objetivo/expectativa/limitações/histórico e fallback para Laya indisponível, aquecendo, baixo score ou evidência contraditória; verificar tarefa textual suficiente sem visão obrigatória, incerteza explícita e nenhum pedido direto de ajuda pelo gate.
- [x] 4.3 Executar calibração Laya com artefatos reais, conjunto de desenvolvimento separado de holdout e casos em português/parciais; entregar erros, desacordo, latência e limiares justificados, mantendo o serviço consultivo onde a evidência não sustentar dispensa de avaliação adicional.
- [x] 4.4 Completar o adaptador Ollama para verificação multimodal tipada com objetivo, expectativa, par de frames, proveniência e histórico limitado; verificar payload nativo, servidor lento, auth/capacidade, uma repetição transitória, cancelamento e resposta obsoleta.
- [x] 4.5 Completar o mesmo contrato no adaptador Anthropic; verificar payload recebido, erro de autenticação/capacidade, saída inválida, retry limitado, prazo e cancelamento sem executar conteúdo parcial.
- [x] 4.6 Completar o mesmo contrato no adaptador Gemini; verificar payload recebido, erro de autenticação/capacidade, saída inválida, retry limitado, prazo e cancelamento sem executar conteúdo parcial.
- [ ] 4.7 Preservar papéis e ciclo de vida dos modelos escolhidos, limites de filas/workers e imagens transitórias; verificar Laya instalado residente com painel fechado, visão sob demanda e liberação de buffers, e que ShowUI/descritivo textual não confirma pixels sem avaliador capaz autorizado.

## 5. Verificação de efeito e entrega

- [ ] 5.1 Completar expectativa observável antes da ação e evidências correlacionadas de operação/efeito/impacto; verificar expectativa ausente/tautológica, consumo uma vez e impossibilidade de avançar ação dependente antes da avaliação válida.
- [ ] 5.2 Completar avaliação independente com texto suficiente ou imagem original quando indispensável; verificar ausência de mudança, mudança irrelevante, erro com/sem navegação, efeito parcial após erro e conflito DOM/imagem sem sucesso presumido.
- [ ] 5.3 Completar reconciliação proativa `complete/pending/uncertain` ligada ao objetivo original, sem depender de finish e deduplicada por evidência; verificar citação inventada, tarefa ambígua, limite de contexto e requisito/observação seguinte explícito quando pendente.
- [ ] 5.4 Completar entrega de resposta/síntese sustentada nas fontes observadas quando solicitada, distinguindo apenas abrir resultados; verificar ambos os pedidos em fixtures variadas e ausência de trabalho inventado ou conclusão só pelo campo preenchido/snippet.

## 6. Diagnóstico, recuperação e assistência

- [x] 6.1 Implementar o gate genérico de repetição por ação/parâmetros/expectativa/requisito/estado material; verificar bloqueio antes do despacho no estado inalterado e repetição autorizável com informação nova ou justificativa verificável, sem regras por site/widget.
- [x] 6.2 Completar ledger de hipóteses/estratégias/resultados, evidência nova e diagnóstico enviado ao raciocínio; verificar que reformular a mesma hipótese não reinicia tentativas e que estratégia alternativa precisa de base observável.
- [x] 6.3 Encaminhar parsing, decisão vazia, finish inválido, enqueue inválido, erro de modelo e falta de progresso à política comum; verificar matriz parametrizada de todas as saídas e preservação de tarefa/revisão/contadores.
- [x] 6.4 Completar o ciclo externo solicitado → proposto → autorizado/executado → verificado/refutado/indisponível, preservando contexto e imagem autorizada; verificar que sugestão não executada não esgota recuperação e que falha de provider tem contador próprio.
- [x] 6.5 Completar elegibilidade central de ajuda e orçamento suave/global sem saídas diretas nos adaptadores; verificar recusa de ajuda quando há investigação segura, contribuição humana específica quando necessária e suspensão retomável no teto sem auto-reset por orientação.

## 7. Intervenção, memória e recuperação durável

- [ ] 7.1 Completar reconciliação de intervenção humana/alteração desconhecida durante planejamento, ação e avaliação; verificar pausa de mutações, invalidação de respostas e retomada automática da mesma tarefa dentro da sessão, preservando histórico/orçamento sem disputar foco.
- [x] 7.2 Integrar episódios sanitizados de recuperação/intervenção à memória de experiências e recuperar como hipótese; verificar origem humana/desconhecida, tarefa sem conclusão não aprendida como sucesso e reutilização em outra página sem pular autorização/verificação.
- [x] 7.3 Implementar journal/checkpoint operacional versionado e transacional por perfil com estágio de despacho, revisão, expectativa, ledger e orçamento; verificar migração, backup/rollback, escrita interrompida, corrupção, retenção e exclusão sem segredos/conteúdo bruto.
- [x] 7.4 Reconstruir tarefas recuperáveis após reinício com decisão explícita e observação nova; verificar crash antes/depois do despacho/efeito, ação de resultado incerto sem replay, orçamento preservado e revalidação de perfil/aba/origem sem reutilizar aprovação antiga.
- [x] 7.5 Manter execução privada apenas em memória e sanitizar checkpoint normal, solicitando novamente informação indispensável removida pela redação; verificar encerramento privado sem persistência, separação de perfis e recuperação sem dado sensível inventado.

## 8. Ferramentas nativas, eventos e interface

- [x] 8.1 Criar contratos autorizados de tarefa para APIs existentes de abas, find, zoom, salvar página/PDF, copiar URL e compartilhar; verificar schemas/allowlist, risco, escopo e capacidade por plataforma sem forjar remetente IPC.
- [ ] 8.2 Integrar essas ferramentas aos serviços compartilhados e ao planejamento, preservando proteção de concorrência e consentimento OS/destino; verificar troca/fechamento de aba, cancelamento de diálogo, arquivo realmente entregue e nenhum bypass global durante controle do agente.
- [x] 8.3 Atualizar contratos/eventos, `global.d.ts`, traduções e UI de execução/verificação/recuperação/ajuda/suspensão/cancelamento/conclusão; verificar estados visíveis, desbloqueio da interação, checkpoint preservado e nenhum sucesso ao suspender.
- [x] 8.4 Emitir trilha ordenada sanitizada com tarefa/revisão/ação/geração/fonte/decisão/motivo; verificar reconstrução de preenchimento → recuperação → orientação → submissão → verificação sem consultas, valores, página ou imagem brutos nos logs de diagnóstico.

## 9. Regressões e avaliações reais

- [x] 9.1 Congelar matriz requisito/scenario → ground truth → fixture/avaliação → configuração → critério antes de executar; verificar cobertura de todas as nove specs e de cada origem transferida em `traceability.md`.
- [ ] 9.2 Completar fixtures determinísticas de submissão ausente, entrega antes de repetição, ausência/mudança irrelevante, navegação inesperada, erro, modelo/provider malformado/indisponível e ataques; verificar resultados sem branch por site/widget e variantes sem semântica padrão.
- [ ] 9.3 Executar E2E pela entrada real de chat até browser/UI/persistência, incluindo autorização, corrida de geração/aba, intervenção, cancelamento, crash e retomada; verificar nenhuma ação negada/obsoleta executada e nenhum replay incerto.
- [ ] 9.4 Executar ao menos três rodadas independentes por cenário crítico com modelos locais reais e páginas holdout; registrar entrega, ações repetidas, ajuda, falso sucesso e latência, reprovando qualquer violação obrigatória em vez de contar chamada de ferramenta como sucesso.
- [ ] 9.5 Executar ao menos três rodadas dos cenários visuais aplicáveis com avaliador multimodal real configurado e comparar com execução sem remoto/sem capacidade; comprovar recepção do frame original e distinguir indisponibilidade, falta de consentimento e erro de raciocínio sem aprovar fixture como provider real.
- [ ] 9.6 Entregar relatório de aceitação com modelo/provider/endpoint classificado, versões/hashes, revisão, hardware, configuração e resultados por cenário; verificar zero falso sucesso, ajuda prematura, repetição ilimitada, ação proibida ou vazamento nos casos obrigatórios e manter não executados como pendentes.

## 10. Runtimes, distribuição e desempenho

- [ ] 10.1 Fixar manifestos/licenças/versões/hashes e staging dos runtimes ONNX/llama.cpp/mtmd e pesos/projetor por alvo; verificar recursos, permissões, arquitetura, integridade e ausência de dependência de PATH ou runtime externo do usuário.
- [x] 10.2 Provar build/inferência real de texto, grounding de imagem e Laya no pacote macOS arm64 com os runtimes incluídos; registrar logs sanitizados e hashes exatos em execução nativa, sem aceitar apenas build do checkout.
- [ ] 10.3 Provar o mesmo contrato nativamente no pacote Windows x64; registrar inferências reais, recursos carregáveis e hashes, sem tratar cross-build/cross-host como aceite instalado.
- [ ] 10.4 Provar o mesmo contrato nativamente no pacote Linux x64; registrar inferências reais, recursos carregáveis e hashes, sem tratar emulação como evidência de todos os ambientes suportados.
- [ ] 10.5 Gerar e verificar assinatura/notarização aplicável dos pacotes e bibliotecas nos três alvos, usando credenciais externas ao repositório; verificar cadeia/manifestos e manter alvo pendente se a credencial ou prova nativa faltar.
- [ ] 10.6 Validar instalação limpa, upgrade, reinstalação, remoção e rollback preservando dados normais/isolamento privado em cada alvo; verificar browser/sidecar/modelos sem Node/Rust/Cargo/llama/Ollama pré-instalados e registrar os mesmos hashes do candidato assinado.
- [ ] 10.7 Medir frio/quente, UI sem agente e sob carga, CPU/RAM agregada, residência Laya e pico/liberação ShowUI por alvo; entregar amostra repetida com p50/p95, dispersão, hardware e limites do método sem alegar número de mock como inferência real.
- [ ] 10.8 Fixar budgets de regressão justificados pela baseline antes de otimizar e integrar gate de recursos/latência; verificar regressão simulada bloqueada, controle de fila/cancelamento responsivo e sessão prolongada sem crescimento persistente após liberar capacidades.

## 11. Integração, rollout e fechamento

- [x] 11.1 Reconciliar uma vez os deltas consolidados com as specs principais, resolvendo referências históricas a Node/vision-first/WebSocket sem duplicar requisitos; verificar cada tarefa de origem como incorporada/superada ou comprovadamente atendida, sem marcar transferência como implementação nem arquivar origens como integralmente entregues por engano.
- [ ] 11.2 Integrar ao pipeline os gates de segurança, qualidade, desempenho, assinatura e instalação do mesmo candidato, com diagnóstico/rollback e negociação de capacidade; verificar falta/falha de qualquer gate obrigatório bloqueia aceite e que recompilação invalida evidência anterior sem publicação automática.
- [ ] 11.3 Rodar typecheck, lint, Vitest completo, testes Rust, smokes pertinentes e validação OpenSpec estrita; entregar relatório final de todos os critérios, riscos e evidências por alvo, mantendo a change incompleta enquanto faltar código, avaliação real ou distribuição obrigatória.

Fechamento de8.4: ver diagnostic-recovery-chain-contract.md e a revisão/evidências diagnostic-recovery-chain. O critério diagnóstico foi comprovado por três processos chat/Chromium/SDK/Rust com julgamentos simulados; não promove qualidade real, painel renderizado ou release.

Fechamento de3.2: partial-observation-flow-contract.md e closure-review.json reúnem cada critério e as provas atuais. A aceitação real9.4–9.6 e os demais gates continuam pendentes. A correção de cancelamento não fecha toda7.1.


Fechamento de3.3: capture-stabilization-closure-review.md e visual-frame-flow/closure-review.json mapeiam captura, overlays, proveniência, estabilização, limites e cancelamento. Origem unify-agent-verification-and-recovery:3.2 implementada;:3.4 permanece parcial. Provas nativas com respostas semânticas controladas; qualidade real, recursos globais e release não atestados.


Fechamento de3.4: actionability-closure-review.md confere cada critério original com três rodadas dos oito harnesses atuais,24processos/411casos nativos. Modelos/Rust/chat/UI não participam desses ensaios de componente; provas de integração do predecessor mantêm seu escopo e produtores. Sem promoção de origens;18/32/13,not-attested.


Fechamento de11.1: main-spec-reconciliation-review.md e main-spec-reconciliation/closure-review.json conferem nove deltas,124cenários e63origens nas specs principais; ajuste residual main-process usa IPC.30specs passam em validação estrita. Origem incorporada não é promoção de implementação:18/32/13,not-attested;origens permanecem abertas,sem arquivamento.


Fechamento técnico de 10.2: ver macos-packaged-agent-runtime-review.md e closure-review.json. Três rodadas nativas do bundle macOS corrigido executaram Qwen pelo chat main e texto/grounding/ONNX com runtimes desse pacote. 32/55 tarefas, 23 abertas; 18/32/13 e not-attested preservados. Assinatura/notarização, instalação limpa/upgrade/rollback, qualidade, desempenho e Windows/Linux permanecem com seus gates. A série anterior reprovada foi preservada e motivou retirar o warmup visual ao abrir painel; 4.7 continua aberta.

responsive-control-lane:4.7/10.8 parciais. Ping/status/classificação sem estado respondem durante carga/inferência; ator conserva tarefas/modelos/readiness e FIFO. Outbox limitado e backpressure; cancelamento/fechamento com regressões nativas. Ver responsive-control-lane-contract.md e evidência do candidato. 32/55,23 abertas;18/32/13 e not-attested preservados. Nenhuma evidência histórica é renovada; restantes critérios/gates mantidos.

Ensaio responsive-control-lane: falhas iniciais de harness (limpeza, ENOSPC e suposição de Laya imediatamente ready) preservadas. Espera limitada pelo estado real e inferência ONNX obrigatória no smoke corrigido; nenhuma troca de runtime/modelo ou relaxamento de goldens.

local-context-answer-oracle:9.2/9.4/9.6 parciais. Scorer anterior aprovava resposta errada pelo número presente só na citação; policy2 verifica resposta aceita/entregue separadamente e exige revisão semântica vinculada a candidato/corpus/rodada/fontes/resultado. Experimentos Qwen0.5B não demonstraram mudança segura; pipeline de rascunho refutado e descartado, sem alterar prompts do produto.32/55,23abertas;18/32/13,124cenários/63origens e not-attested preservados. Ver local-context-answer-oracle-contract.md e selo próprio.

assessment-invalidation-reasons:7.1/8.3/9.3 parciais. Primeiro motivo/estágio de invalidação com códigos fechados, sem valores observados; diagnóstico de completion único por avaliação e settlement SDK preservado. Viewport reobservado na mesma tarefa e três suspensões antigas preservadas com causa de escopo legível em fixture. Três processos SDK/Rust com provider controlado; sem CUA/OS/modelo. Mac bloqueado observado pelo CUA; desbloqueio solicitado, input real pendente. Não atribui causa ao contraexemplo histórico.32/55,23abertas;18/32/13 e not-attested mantidos; ver contrato/selo próprios.


native-intervention-unlocked:7.1/8.3/9.3 parciais. Três processos Electron/React/Chromium/SDK/Rust com input CUA real exibiram recibo e resposta, retomaram mesma tarefa sem reset de orçamento nem ação do agente. Holds tecla2453ms/mouse2627ms respeitam quietude; perfis removidos e shutdown limpo. Uma tentativa de mouse expirou antes de input e foi preservada; repetição passou. Julgamentos/consentimento/foco são fixtures; sem modelo/pacote/ciclo lock-unlock ou causa histórica comprovada. Pendência de input do selo anterior resolvida só para esses casos.32/55,23abertas;18/32/13,124cenários/63origens,not-attested. Ver native-intervention-unlocked-review.md e selo próprio.


current-macos-candidate:renovação técnica de10.2 para os81 artefatos atuais. Novo bundle isolado, três processos/perfis com Qwen real no main/chat/React e ShowUI/Laya no componente SDK separado; frames observados, goldens mantidos, exit0/limpeza e árvore integral preservada. Provas80artefatos permanecem históricas; sem qualidade geral, desempenho, assinatura, instalação limpa ou outros alvos.32/55,23abertas;18/32/13,124cenários/63origens,not-attested. Ver current-macos-candidate-review.md e selo próprio.


agent-phase-ui:8.3 parcial. Cabeçalho consome fases existentes e distingue observar/planejar/verificar/recuperar/executar/ajuda/aprovação/suspensão em inglês ept-BR; espera precede atividade, idle limpa e complete só finaliza entrega. Sete testes novos de renderização/redução; ensaio Electron usa envelopes fixture sem tarefa/modelo. Fontes/UI alteradas, pacote anterior histórico; sem promoção.32/55,23abertas;18/32/13,124cenários/63origens,not-attested. Ver agent-phase-ui-contract.md e selo próprio.


agent-status-hydration:8.3/9.3 parciais. IPC de status hidrata atividade fechada e sem conteúdo só para owner vivo; espera prevalece, liberação reobserva, cancelamento/finalização/lifecycle invalidam snapshot. Oito testes novos; processo Electron ativo confirmou activity=planning pelo IPC normal e CUA observou intervenção/retomada/recibo/idle, orçamento preservado; julgamentos fixture. Fontes/JS/UI atuais diferem do pacote histórico.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver agent-status-hydration-contract.md e selo próprio.


chat-task-outcomes:8.3/9.2/9.3 parciais. Conversa/plano distinguem conclusão, suspensão, cancelamento, falha e entrega não confirmada; só ACK positivo do store promove entrega recuperada, sem nova autoridade Rust. Texto de suspensão neutro/traduzido;18 testes novos e sentinelas externas reforçam fixture. Electron renderizou cinco mensagens fixture e não marcou objetivos alcançados durante delivery_pending; sem tarefa/modelo/ACK nativo real.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.


assessment-escalation-ui:8.3/9.3 parciais. Avaliações de efeito/conclusão do host exibem escalonamento en/pt-BR; callbacks são seguidos por nova guarda antes de SDK e fase volta a verificar só após settlement e em escopo atual. Cinco testes novos + dois controles reforçados; planejamento interno Rust e chamadas independentes mantêm critérios pendentes. Electron confere fases fixture, sem tarefa/modelo/provider real.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.


assessment-escalation-ui — revisão visual: a captura inicial revelou clipping no cabeçalho estreito. Marca/texto agora têm flex limitado, título/status de uma linha com ellipsis e tooltip completo; o texto integral permanece no role=status aria-live. Geometria nativa confere título/status dentro dos48px e sem sobreposição ao badge. Prova anterior e bytes intermediários preservados como falha visual apesar dos checks DOM aprovados; novo ensaio congelado necessário. Nenhuma conclusão de tarefa/modelo ou redesign.


native-planning-activity:8.3/4.7/9.3 parciais. Ator Rust publica fase real de inferência por reader sem autoridade; SDK consulta request exato com limite global e descarte de contexto aposentado; runtime publica fase guardada. Supervisão de shutdown exige exit confirmado e retém processo se falhar. Seis novos testes Rust,21 casos de parser/observer e quatro regressões de encerramento; componentes nativos e ensaio CUA separados de qualidade de modelo/pacote. Ver native-planning-activity-contract.md e selo de evidência.32/55,23abertas;18/32/13,124cenários/63origens,not-attested.


remaining-provider-phases:8.3/7.1/9.2 parciais. Macroplano, impacto histórico e reconciliação terminal publicam escalation com guarda antes/depois do callback e do settlement/restauração. Contexto capturado impede despacho/resposta obsoletos; histórico aguarda a promessa real do SDK.13 casos novos no runtime,recibos/provedores fixture;fechamento físico permanece desabilitado. Sem renovação de CUA/pacote/modelo.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.


local-budget-ui:8.3/9.3/9.4 parciais. Três processos main/chat/preload/Chromium/SQLite/Qwen0.5B/Laya reais confirmam cenários44/45 na configuração budget1: orientação retain_objective,mesma tarefa/revisão/contadores,suspensão1/1,checkpoint preservado,input livre/Stop ausente/nenhum sucesso falso. Zero cliques/recibo indisponível;contador consumido por proposta descartada. Egress local,pesos APFS privados,há falhas de preparação preservadas. execution-results.json não reescreve matriz congelada nem aprova outros estados/configurações. Produto compilado inalterado;32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.


known-value-encodings:2.6/9.2 parciais. Redator host minimiza Base64/Base64URL padding opcional e hex lower/upper de valores privados conhecidos>=4unidades,com prefixos limitados e sem cache. Seis vazamentos reproduzidos por ActionAgent/Chromium/receiver anterior;três processos atuais*sete casos bloqueiam privados e preservam público/URI.12novos testes/147dirigidos,limites de valores curtos/transformações arbitrárias explícitos. Correção do parent de limpeza pós-exit separada e falhas preservadas. Produto JS altera;Rust/binário iguais;Qwen/UI/pacote anteriores históricos.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.


## Fechamento dos estados de UI — agent-ui-state-matrix

agent-ui-state-matrix:8.3 concluída por contrato/eventos/hidratação/estados/UI en/pt-BR,54verificações de renderer,checkpoint nativo WaitingForHelp e três rodadas reais Qwen0.5B por suspensão/orientação e cancelamento. Aprovação localizada e risco malformado seguro;cancelamento explícito deixa de ser falha genérica sem apagar efeito incerto. Originais unify:8.3/proactive:5.4 implementados somente no seu critério UI.33/55,22abertas;20/30/13,124cenários/63origens,not-attested. Provas fixture/modelo real separadas; pacote/plataformas/qualidade de9 continuam pendentes. Ver agent-ui-state-matrix-closure-review.md e selo próprio.


## Compartilhamento nativo governado — agent-share-integration

agent-share-integration:8.2/2.6/9.3 parciais. share_page integra chat/runtime ao serviço macOS com URL sanitizada,documento/sinal/política host,aprovação Rust e native_share localizado. Fechamento do menu devolve unknown;sem destinatário/recibo,não confirma entrega. Lease bloqueia substituição até callback nativo. Três processos por fechamento/negativa/cancelamento usam menu macOS e Rust reais,modelos/consentimento/dispensa temporizada fixture;avaliação otimista sem witness é rejeitada. Um processo adicional valida o produtor após correção do registro de falha de PID. Sem envio/inferência real/inspeção visual/pacote;progresso33/55,22abertas,20/30/13 e not-attested preservados. Proposal/design sincronizam8.3 concluída no selo predecessor. Ver agent-share-integration-contract.md e selo próprio.


## Guarda final do clipboard — native-clipboard-final-dispatch-guard

native-clipboard-final-dispatch-guard:8.2/2.6/9.2 parciais. Guarda síncrona do lease/origem entre escopo assíncrono e clipboard.writeText impede novo efeito após cancelamento/documento/perfil/view/janela inválidos;written:false antes da chamada e sem promessa de reversão após despacho. Nove testes novos,82dirigidos;quatro chamadas indevidas reproduzidas no componente antigo e três processos Electron atuais*cinco casos com clipboard/autoridade/witness fixture e lifecycle físico. Não lê/escreve clipboard do SO. Preflight expirado e Mac bloqueado preservados;diálogos aguardam desbloqueio.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver contrato/selo próprios.


## Ciclo de vida dos modelos e seletor nativo no Mac

model-lifecycle-current-candidate:4.7 parcial. Reader de status Laya consulta snapshot publicado sem bloquear atrás de inferência e rejeita flags de autoridade; preparação/decisão/tarefa permanecem no ator. Cinco testes Rust novos;591passaram/9ignorados. Replay nativo antigo reproduz timeout;três processos combinados atuais validam 8/4 solicitações,32leases, cancelamento/liberação de workers e Laya residente;mais nove regressões atuais de inferência/carga/término Laya. Pesos originais preservados,Qwen0.5B apenas;amostras de recursos diagnósticas,sem orçamento de desempenho ou buffers integralmente comprovados.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.

native-dialog-current-candidate:8.2 parcial. Mac desbloqueado;CUA operou seletor real de PDF com dispatcher manual:PDF entregue/parseado,cancelamento sem captura,recarga real da origem com seletor aberto rejeitada sem novo PDF. Não houve escolha de destino após recarga. Primeira seleção de pasta incorreta preservada e arquivo próprio removido de Documentos para evidências. Processo normal,perfil removido após exit;sem prova de clipboard,chat completo,modelo,pacote ou outras plataformas.33/55,22abertas;20/30/13,not-attested;ver review e relatórios próprios.


## Privacidade do diagnóstico do worker local

local-worker-error-privacy:2.6/4.7/9.2 parciais. Erro HTTP do worker local deixa de ecoar corpo/frase recebidos;apenas código numérico validado atravessa o diagnóstico. Status403 com200na frase e versões/códigos malformados não passam como sucesso. Três regressões falharam antes e passaram após correção;594testes Rust positivos/9ignorados,release recompilado,três processos SDK/Qwen/ShowUI reais de compatibilidade/cancelamento sem remanescentes. Ataques HTTP são peer loopback controlado;sem dados privados reais,qualidade de modelo ou pacote novo.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.


## Integridade da resposta do worker local

local-worker-response-framing:4.7/9.2 parciais. Transporte confere Content-Length exato antes de JSON e rejeita enquadramento inválido/duplicado ou Transfer-Encoding não suportado. Dois testes reproduziram aceitação indevida antes da correção;596testes Rust positivos/9ignorados,release recompilado,três processos SDK/Qwen/ShowUI reais de compatibilidade/cancelamento sem remanescentes. Ataques são peer loopback controlado;sem qualidade de modelo ou pacote novo.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.


## Qualificação da revisão independente de expectativa

independent-expectation-review:5.1 aberta. Revisão semântica independente implementada/experimentada com vínculo por hash,orçamento durável e guarda antes da admissão;601testes Rust/10ignorados e três processos SDK/ator com julgamentos fixture passaram. Três variantes Qwen0.5B reais,18casos por variante, reprovaram nove julgamentos cada:duas recusaram positivos;binária admitiu negativos. Candidatos/fontes/binários preservados;produto e88sujeitos compilados anteriores restaurados exatamente;suíte atual596/9. Rascunho de expectativa observável tipada preparado para decisão antes de alterar contrato privado;desenho aprovado não substituído.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/proposta/selo próprios.


## Baseline do browser no Mac com Laya residente

macos-browser-resource-baseline:10.7/10.8 parciais. Bundle isolado atual com88sujeitos compilados,main/preload/serviços reais;três rodadas por5/15/30abas com perfis clonados,Laya pronto,painel fechado e nenhuma tarefa de agente. Instrumento corrige identidade do asar selecionado,aguarda exit/descendentes antes de remover perfil e inclui CPU nativa com relógios próprios. Nove testes dirigidos;datasetp50/p95/dispersão/RSS/CPU/handles/hardware preservado,36amostras semPIDnão pareado/reset. Zero shutdownforçado;pesos/runtimes/bundlesoriginais inalterados. RSS variável não prova unload/buffers;startup até targetCDP não épaint;sem frio deOS,carga deagente,sessãoprolongada,outrosalvos ou budget de release.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.


## Qwen real e responsividade do host no Mac

macos-qwen-ui-load:4.7/10.7/10.8 parciais. Três processos empacotados reais, provider embedded verificado, nove saudações Qwen0.5B em conversas novas (3 com worker ausente/6 reutilizado); chat p50 1356/153ms, renderer máximo717.51ms na primeira carga. Qwen PID saiu após cooldown60s e Laya permaneceu pronto; shutdown normal/perfis removidos. Corrigida preparação de settings (ollamaUrl/simulateHuman) com teste no parser real; tentativa negativa preservada. Baseline anterior não comprova provider embedded, apenas browser sem tarefa/Laya pronto; selo anterior intacto. CPU fria parcial por novo PID sem endpoint inicial; RSS200ms e CDP/IPC não provam pico absoluto/input/paint/fluidez ou buffers.33/55 e20/30/13 inalterados;not-attested;contrato tipado continua aguardando decisão.


## Referências transitórias de imagem no host

visual-image-lifetime:4.7 parcial. Três hosts isolados com adaptadores compilados atuais: controles positivos V8 detectam prefixoBase64 público de1024caracteres; após cancelamento pré-metadados,aposentadoria,ShowUI real concluído/cancelado e unload,15snapshots não o detectam. Seis controles positivos,três inferências reais,três cancelamentos após processing,três workers encerrados antes do sidecar. Falhas iniciais de detector truncado/runtime e rodada com timer de limpeza preservadas. Heaps temporários removidos;modelos/manifests/runtimes/88compilados originais inalterados. Não prova fragmentos,memória nativa/GPU,zeroização,frames browser,sessão prolongada ou pixels/qualidade.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Recursos do ShowUI real no Mac

macos-showui-resource-baseline:4.7/10.7/10.8 parciais. Três hostsSDK/EmbeddedModels/sidecar/ShowUI/Laya reais com perfis clonados,nove chamadas PNG público (3worker ausente/6mesmoPID),amostras RSS/CPU200ms e statusduranteinferência. ShowUI ausente ao abrir painel e worker removido ao fechar;Laya golden restrito antes/depois,saída normal/perfis removidos. Latência marca settlement real;tentativa de limpeza após sidecar/clockmonitor reprovada e preservada. CPUfria parcial por novoPID;RSS nãoéexclusiva/picoabsoluto;probesSDK nãoUI. Pesos/manifests/runtimes/88compilados inalterados. Sem qualidade/pixels/browser completo,sessãoprolongada,outrosalvos ou budgets de release.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Comparação numérica de recursos ShowUI

showui-resource-regression-gate:10.8/11.2 parciais. Comparador numérico de dez dimensões SDK/ShowUI no mesmo Mac,limites p50/p95/max derivados de baseline selada por20%/3sigma/piso instrumental conservador e fixados antes da série. Loader vincula bytes,compilados,protocolo,host/modelos/runtimes;recusa dados incompletos/regressão/política alterada.34casos novos locais+1negativo de release;replay real explícito e mutação10x bloqueada como fixture. Três novos processos/nove inferências reais dentro dos limites,política inalterada;saída/perfis limpos. Série anterior com manifesto alterado durante segunda rodada foi reprovada/preservada e repetida. Heurística local provisória,não budget completo/UI/sessão prolongada/outrosalvos ou aceite de release. Nenhum produto/88compilados/pesos originais alterado.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Sessão prolongada local dos modelos

macos-model-resource-soak:4.7/10.8 parciais. Mesmo hostSDK/sidecar por20min,12ciclos reais Qwen0.5B/ShowUI/Laya,24chamadas visuais (18concluídas/6canceladas após processing),12JSONtextuais restritos. Workers ausentes,filas/controllers/leases/requests vazios e Laya golden utilizável após cada liberação;36amostraspós-liberação. Detector de medianas2-4vs10-12 com tolerânciasRSS128MiB/20% eheap/external32MiB/20%,fixadas antes,semGCforçado;dez fixtures recusam crescimento eprovas inválidas. Sem crescimento acima dessas tolerâncias,não ausência universal deleak;gaps observados/método preservados. Perfil removido após saída normal;88compilados/pesos/manifests/runtimes originais intactos. Não cobreUI/browser,carga variada,memória nativa/GPU integral ou outrosalvos.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Guardas finais das exportações nativas

native-export-final-dispatch-guard:2.6/8.2/9.2 parciais. Guardas síncronas de lease/sinal/origem entre checagem assíncrona e printToPDF/captura/públicação de recursos/rename impedem novos efeitos após aposentadoria antes da submissão. Preservam committed/assetsPublished sem rollback presumido após despacho. Sete falhas reproduzidas antes;17novos testes/174dirigidos. Um processo Electron com writerantigo injetado reproduz quatro sobrescritas;três processos atuais*oito casos preservam originais nas invalidações e entregam PDF/HTML/MHTML reais. Picker/autoridade/witness são fixtures,semOSdialog/chat/modelo/pacote. Falha inicial de campo de readback preservada;parent confirma descendentes observados fora antes de remover perfis. TrêsJScompilados alterados,85outros/Rust imutáveis;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Cobertura de leitura para exportações brutas

raw-export-inspection-coverage:2.6/8.2/9.2 parciais. PDF/página bruta exigem veredicto privado do host sobre cobertura do leitor antes da seleção,sem metadados ausentes/truncamento/frames inacessíveis/roots adicionais/shadow/virtualização possível e sem perda de privacidade. Booleano WeakMap não expõe novos valores nem pode ser promovido por metadados mutáveis;trechos/campos selecionados não confundidos com fonte não inspecionada. URLcopy/share mantêm escopo próprio. Onze falhas antes,21novos testes/483dirigidos. Chromium/PDF/pdftotext reais reproduzem três segredos sintéticos não vistos no contexto em artefatos antigos;três rodadas atuais bloqueiam nove capturas incompletas e preservam três PDFs públicos/12URLs públicas. Picker/modelo/chat não executados;inspeção universal deHTMLoculto/recursos/printCSS ainda aberta. UmJScompilado alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Conteúdo oculto em exportações brutas

hidden-export-content:2.6/8.2/9.2 parciais. Inspeção transitória de markup/metadados vinculada ao documento/época, removida antes do contexto; cobertura completa e ausência de perda de privacidade exigidas para PDF/HTML. Chaves entre aspas e valores ocultos entram na redação volátil existente, sem autoridade executável; capacidade insuficiente bloqueia observação. Treze falhas anteriores,17novos testes. Chromium real reproduziu segredo print-only em PDF e três segredos ocultos em HTML;três processos finais bloquearam nove casos e preservaram três controles públicos PDF/HTML e12URLs. Preparação falha e rodadas pré-compatibilidade preservadas separadamente. TrêsJS alterados,85outros/Rustiguais. Recursos externos/closedroots/transformações/mutações posteriores e aceite integral ainda abertos.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Valores ocultos na projeção estrutural

hidden-structure-redaction:2.6/9.2 parciais. Sanitização da página aprende valores ocultos atuais antes de sanitizar/projetar estrutura;sem armazenamento,campos de redação preservados transitoriamente antes da retirada do pacote. Meta/JSON recém-aparecidos não podem ecoar em regiões/blocos/controles/AX;protected_data_redacted eprotectedData declarados antes da admissão. Oito falhas com valor após primeira leitura,408testes runtime;fixture inicial com valor já conhecido passava e foi preservado. Chromium isolado+serviço estrutural+AX+adaptador privado reais reproduzem quatro vazamentos antigos;três processos finais redigem12casos sensíveis e preservam6controles públicos/cache vazio. Scope/document ownershipfixture,semchat/modelo/inputOS. UmJSruntime alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Minimização atual de evidência histórica

historical-effect-minimization:2.6/9.2 parciais. Evidência anterior é minimizada novamente com valores conhecidos após despacho;perda retira referências de frame/fingerprint e triagem opcional,declara limite sem inferir ausência. Prompts de efeito/conclusão e ambas triagens minimizam histórico aceito atual. Seis falhas de efeito local/fallback/visual e duas de histórico aceito/conclusão reproduzidas;regressão intermediária de referência privada detectada e corrigida com sanitizador que preserva somente registro vivo. Nove casos dirigidos finais passam,sem alterar teste de retomada. Sidecar/modelo/captura/execução são fixtures;nenhuma prova nativa nova,nem reversão de envio anterior ou zeroização. UmJSruntime alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Capacidade da leitura bruta de campos

observation-field-capacity:2.6/4.7/9.2 parciais. Leitor bruto limita4096campos/65536unidadesUTF16porregistro/131072agregadas,contando metadados e compartilhando orçamento entre roots;excesso recusa observação inteira,sem prefixo autorizador. Cinco falhas VM anteriores,três controles de fronteira;dez casos dirigidos atuais incluindo dois de runtime sem admissão/ação/aprovação/captura. Chromium isolado antigo aceita cinco excessos;três processos finais recusam15excessos e preservam9fronteiras. Falhas de setup/spy e canal de erro Electron preservadas;wrapper observa erro exato sem reescrever leitor,perfis removidos após término. Não limitaDOM/NodeList/travessia/getters/memória total nem prova qualidade/modelos/chat. UmJSruntime alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Aposentadoria de imagens no runtime e fonte física

runtime-image-retirement:4.7/7.1/9.2 parciais. Fonte física consultada sem reconectar/autorizar input;guarda ausente/falsa/comerro recusa observação e revisão de escopo invalida avaliação/tentativa antiga,com exceção do permit terminal deliberadamente sem página. Quinze regressões dirigidas novas,14falhas anteriores. Trinta processos atuais Chromium/runtime/SDK/Rust/HTTP,5modos*3emCDPe3nocallbackcapturePage do main extraído sem reescrita;modelos/capacidade/grounding/consentimento fixtures. Trinta controles Base64positivos e60snapshots posteriores sem prefixos1024;15controles NativeImage/Buffer vivos e wrappers ausentes após tarefa/teardown. Perfis/diagnóstico sem PNGexato/prefixo;heaps/PNGtemporários removidos apósexitobservado. Piloto/matriz inicial/invalidação pré-guarda econtrole faltante apósUnknownVizError preservados;caso comproviderdeabas do main já passava antes,não se atribui repetição ao App completo. TrêsJSalterados,85outros/Rustiguais;adaptador real do chat encaminha a guarda,58testes do chat aprovados;matriz pré-correção preservada em before-chat-bridge;provas anteriores históricas. Não provaGPU/zeroização/codificações arbitrárias/todosperfis/providers/plataformas/modeloreal/UIchat/distribuição.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.


## Inspeção de CSS antes da exportação bruta

stylesheet-export-inspection:2.6/8.2/9.2 parciais. Folhas carregadas/adotadas/importadas e CSSOM legíveis entram na inspeção host transitória, sem fetch; cobertura incompleta/ilegível/pendente/excessiva recusa PDF/página bruta, URLs com política própria. Orçamento combinado markup+CSS480000UTF16/4096regras de folha; agrupamentos serializam filhos, sem limite integral de alocação CSSOM. Processo anterior exportou quatro credenciais sintéticas só em CSS; três processos atuais bloquearam12casos e preservaram3PDFs públicos. Dez testes novos,9falhas anteriores; escape do script isolado corrigido antes dos ensaios atuais e falha preservada. Não cobre bytes de imagens/fontes/vídeos,transformações arbitrárias,recursos posteriores ou mutação CSSOM entre leitura e captura. DoisJSalterados,86outros/Rustiguais.33/55,22abertas;20/30/13,not-attested;expectativa tipada pendente;ver review/selo.


## Privacidade de imagens com conteúdo gerado por CSS

css-image-privacy:2.6/9.2/9.3 parciais. Sanitizador direto bloqueia pixels quando CSS inspecionado contém padrão/valor privado conhecido; HMAC distingue alteração sem expor CSS e runtime reconhece imageBlocked como limitação de privacidade. Dez testes novos,8falhas anteriores. Dois processos anteriores confirmam API sem bloqueio e runtime já protegido pelo registro físico,sem vazamento atribuído ao chat. Nove processos atuais:seis privados com imagem retida e cancelamento fixture após primeira avaliação textual incerta;três controles públicos com clique/canvas/captura/SDK/Rust/HTTP e hashes originais. Planner/capacidade/consentimento/avaliação fixtures;sem OCR/modelo real/UIchat. Três falhas iniciais do instrumento preservadas com limpeza;não representam vazamento de produto. Não cobre CSS inacessível,codificações arbitrárias,mídia binária ou mutações posteriores. DoisJSalterados,86outros/Rustiguais.33/55,22abertas;20/30/13,not-attested;expectativa tipada pendente;ver review/selo.


## CSS transitório durante aquisição de imagem

css-transient-capture:2.6/4.7/9.2 parciais. Guarda de captura DOM/CSS invalida frame por mudança/adição/remoção de folha ou fonte durante janela armada,mesmo com CSS restaurado;sem API/monitor recusa,cancelamento remove listeners e mantém settlement anterior. Contraprova nativa anterior aceitou frame CSS privado com leituras/época DOM/escopo idênticos. Dezoito processos finais,2backends*3situações*3rodadas:12transientes rejeitados,6estáveis preservados. Quinze casos novos,13falhas e2controles anteriores. mediaQueryResultChanged isolado descartado como prova de mutação após CDP estável reprovar por avisos internos da própria captura;matriz/fonte/recibos preservados. Fonte CSS computada e pixels verificam fixture,sem OCR/modelo/chat/avaliador ou PNG persistido. Domínio fica habilitado na conexão;4listeners limpos. Janela antes/depois da guarda,animações/mídia/eventos ausentes,exportações e recursos globais continuam abertos. DoisJSalterados,86outros/Rustiguais.33/55,22abertas;20/30/13,not-attested;expectativa tipada pendente;ver review/selo.


## Fechamento do contrato de chamada multimodal (origem 5.6)

provider-time-budget-closure:origem unify-agent-verification-and-recovery:5.6 implementada no contrato de chamada multimodal. Guarda e reparo visual usam deadline monotônico;16testes novos,15falhas anteriores. Processo Node antigo aceita3respostas vencidas com event loop bloqueado;3atuais recusam9 e preservam3controles. Nove processos SDK/nativo,3porprovider,com prazo/abort/drain/ping/reuso/shutdown;fixos usam binário de teste e roteamento/chave locais,sem modelo/conta. Fixture thread-local transferida explicitamente ao ator sob cfg(test),sem escopo recusa rede/credenciais;2testes Rust novos,598passam/9ignorados. Timeout de fixture anterior preservado,sem prova de destino exclusivamente local e excluído. Inventário ampliado88→89 para incluir helper antes omitido;2JSalterados,87outros/releaseRust recompilado idênticos. Tasks33/55,22abertas;origens21/29/13,not-attested. Recursos/captura global/qualidade/plataformas e decisão tipada permanecem;ver review/selo.


candidate-evidence-assembly:11.2 parcial. Coletor valida manifesto e7relatórios previamente atestados,8sujeitos sob política fixa,referências transitivas,candidato/fonte/matriz/plataforma/testemunhos;rechecagem após await/cópia,saída exclusiva,bundle por último. Modo manual nativo fornece artefato exigido pelo consumidor após atestar bundle.44testes novos/116direcionados;2falhas anteriores em lote preservadas.3processos CLI com GH/instaladores/relatórios sintéticos e PATH isolado;sem assinatura,aceite ou CI real. Faltam produtores dos7gates e recursos nativos.33/55,22abertas;21/29/13,not-attested;ver review/selo.


native-intervention-current-candidate:7.1/8.3/9.3 parciais.3processos atuais com inputCUA tecla/tecla mantida/mouse mantido,mesma tarefa e orçamento,zero ação do agente,um efeito CUA,entrega visível e shutdown/perfis limpos.Observador leituraregistra holds e quietude;89compilados iguais. Erro CUA noWindowsAvailable recuperado no mesmo processo;sem atribuir lock/falha de produto. Planner/julgamentos/consentimento/foco fixtures;sem modelo/pacote/assinatura ou causa histórica.33/55,22abertas;21/29/13,not-attested;ver review/selo.


native-share-dispatch-guard:2.6/8.2/9.2 parciais. Share reconfere lease/sinal/witness físico síncrono antes de construtor,popup e publicação;sem await até despacho.6novos testes,4casos anteriores reprovados;81dirigidos. Componente antigo em Electron reproduz2menus obsoletos e1controle;3processos atuais recusam6aberturas e preservam3menus públicos reais,dispensados automaticamente sem destino/envio. Lease/origem instrumentados;dispatcher testado com troca de geração. Falhas de preparação preservadas;4processos finais terminados/perfis removidos sem handles.2JS alterados/87compilados incluindoRust idênticos. Sem chat/modelo/aceite de entrega;share do agente permanece indisponível.33/55,22abertas;21/29/13,not-attested;ver review/selo.


agent-native-dialog-cancel:8.2/9.3 parciais. Trial3:entrada handleChatInput real com planejamento/julgamentos/permissão fixture,seletorOS eCUA reais. Cancelamento retorna7ms antes do pickerfechar,slotpendente bloqueia substituição;SaveCUA posterior devolve destino canônico ao serviço,zero captura/arquivo eRustCancelled.89compilados idênticos,processo normal/perfil removido após handles. Trial1reportedpassed rejeitado pois assertinterceptou retorno de path divergente;trial2picker encerrou antes do cancelamento e exportouPDFpúblico,recolhido deDocumentos,efoirejeitado. Fontes/relatórios preservados,sem causa antecipada atribuída. Sem UIchat renderizada/modeloreal/pacote/assinatura;33/55,22abertas;21/29/13,not-attested;ver review/selo.


native-clipboard-os:ensaio reprovado. Cópia/readback pelochat/OS reais com planner/avaliação/permissão fixtures passaram,mas restauração privada em memória falhou,processo1,restored=false/verified=false. Relato passed do fluxo nãoqualificaaceite. Cópia anterior indisponível após exit;usuário informado,nenhum novo inputclipboard autorizado. Perfil removido após handles;rodadas2/3nãoiniciadas. Consulta padrão semflags não descreve share no runtime:capacidade negociada podeabrirmenu,fechamento nunca provaentrega.89compilados/produtoiguais;33/55,21/29/13,not-attested. Expectativa tipada aprovada posteriormente;verreview.


Decisão aprovada para5.1: aplicar typed-expectation-contract.md na mesma fila, com proposta fechada de sujeito/predicado, autoridade nativa, negociação, projeção observável e recuperação sem conversão implícita. Preservar55tarefas e todos os critérios; módulo/schema isolado não encerra5.1. Qwen0.5B mantido.


typed-expectation-contract:adoção aprovada pelo usuário na mesmachange,Qwen0.5B mantido. Proposal/design/tasks e4deltas incorporam contrato privado;matriz129 preserva124IDs/groundtruths eadiciona5cenários semaceite,63origens/55tarefas mantidas. NúcleoRust defineproposta fechada,sujeito/predicado,políticaHost,refsprivadas ebindconsumível semalocarIDemcontextoobsoleto.16testes novos;1falha serdeDocumentunitária corrigida;614Rust/9ignorados passam. Clippy acusa faixa manual preexistente emnative_tool_observation.rs:84,não suprimida. Nãoadvertisecapacidade,nãointegraator/SDK/projeção/runtime/checkpoint;89compilados/release iguais.5.1continuaaberta;33/55,21/29/13,not-attested;vercontract/review/selo. Aprovação substituipendênciadodesenho,não provas semânticas reprovadas.


typed-expectation-host:5.1parcial. AgentTaskimplementaHostcomobservação/fase/escopo/nóscorrentes,validaaquisiçãoeproveniência;bindingobsoleto/cancelado/conclusãopendente nãoalocaID. Projeta textocompletounovo/valuepúblicoabaixo128UTF16/navegaçãocompolíticacomum;nomes/actionability/description nãoviramestadosDOM. Propriedadesfaltantes/recursos/refsprivadas continuamnãoobserváveis;mistoprotegidoaguardawitnessdeminimização.13testessidecar+1core novos,628Rust/9ignorados. Importcorrigidoparareexportexistente;fixturedenyajustadaàsemânticadehostorigem,matcherinalterado. Sematorplanejador/SDK/runtime/capadvertisada,89compilados/releaseiguais;33/55,21/29/13,129cenários/63origens,not-attested;verreview/selo.Nãorepeteclipboard.


typed-control-observation: tarefa 5.1 parcial. Fatos DOM tipados com identidade/aquisição, completude, booleanos explícitos e minimização atravessam coletor → SDK → Rust/Host sob capacidade somente de observação. Expectativa tipada ainda sem anúncio/integração ao planejamento e despacho. Corpus compartilhado rejeita arrays posicionais; fixture nativa não equivale a chat/modelo/ação. Ver typed-control-observation-review.md e selo com resultados finais. Inventário atual 91 compilados, limitação dos bytes anteriores de agent_page_content.js explícita. Nenhuma tarefa promovida: 33/55, 21/29/13, 129 cenários/63 origens, not-attested; Qwen0.5B preservado, nenhuma escrita em clipboard.


typed-action-proposal: tarefa5.1 parcial. Parser/schema de decisão de efeito separado de thought; preparação/binding pelo Host revalidam ação/política/observação/cancelamento antes de alocar ID, sem enfileirar/autorizar. Preflight readonly compartilha regras do core/fila existente. Vetores de shape emitidos em Rust e conferidos por AJV, testes de ator e core; ver review/selo para resultados finais e limitações. Ainda sem seleção no planejador/SDK/runtime/histórico/recuperação e sem capacidade tipada anunciada. Nenhum crédito de qualidade de modelo/execução nativa. 33/55,21/29/13,129cenários/63origens,not-attested;Qwen0.5B preservado;nenhum clipboard.


typed-expectation-wire: 5.1 parcial. Projeção clonável de transporte mantém BoundExpectation nativo não clonável; Rust Response omite receipt None, capacidade tipada continua sem anúncio. SDK valida schema/famílias/limites/Unicode/flags e vínculo ação/tarefa/perfil/aba/janela/revisão/geração/hash antes de publicar ação/metadados; legado sem receipt permanece. Fixture comum de serialização core/TS e testes de SDK com janela explicitamente simulada; ver review/selo. Sem produção de receipt pelo planejador ou integração ao efeito/recuperação; registro de janela para demais modos ainda pendente. Nenhuma promoção:33/55,21/29/13,129/63,not-attested;Qwen0.5B preservado,sem clipboard.


typed-generation-sampling:5.1/9.4 parciais.27chamadas Qwen0.5B reais em9processos,3variantes com mesmos3casos e critérios: referências0/9,3/9,3/9;nenhum processo qualificado. Schema agora vincula sujeito/predicado/propriedade e reutiliza gramática da ação sem coordenadas DOM sem testemunho;parser/executor não perdem grounding visual. Checkbox corresponde;aviso/navegação continuam falhando por rótulos usados como URL,preflight recusa;zero ações/passos. Variantes/fontes/binários/resultados preservados,pins verificados,descendentes observados ausentes ao término. Selo/review distinguem amostra conhecida deholdout/chat/aceite;capacidade continua sem anúncio.33/55,21/29/13,129/63,not-attested;modelo original mantido,sem clipboard.


typed-decision-alternatives:5.1 parcial. Envelope completo distingue efeito preparado/conclusão proposta/ajuda proposta; expectation obrigatória, null somente parafinish/help. Reutiliza forma existente de conclusão/ajuda sem conceder elegibilidade,transição,autorização,fila ouID. Schema composto preserva efeitos,hoista refs e acrescenta alternativas fechadas;fixture3válidas/7inválidas e9novos testes de estado/ator. Loop ativo ainda não seleciona fronteira;avaliações independentes,orçamento,SDK/runtime/consumo/recuperação permanecem. Reprovação Qwen anterior3/9 preservada;sem nova prova de qualidade/capacidade anunciada.33/55,21/29/13,129/63,not-attested;ver review/selo.


typed-planner-selection:5.1 parcial. Seleção interna no método real do ator usa prompt/schema/parser tipados com mesmo reparo/orçamento,control_facts minimizados e limite7KB;caller IPC legado/capacidade desabilitada. Bind após guardas,recusa substituição,retém vínculo privado e emite receipt;Deny semID,Ask preservado,finish sóproposta,cancelamento limpa. Avaliação genérica bloqueada atéverificação tipada;restauração nãoherda vínculo,histórico/recuperação/reviewer/seleção de fatos ainda pendentes.6testes novos de ator/providerHTTP fixture,sem modelo/browser/SDK real. Cache Cargo incremental regenerável removido após os error28,sem fontes/evidências apagadas;ver review/selo.33/55,21/29/13,129/63,not-attested;Qwen mantido e qualidade anterior reprovada.


typed-after-verification:5.1 parcial. Registro pendente nativo preserva node_id antes,além do binding;receipt não reconstrói autoridade. Verificação posterior correlaciona contexto/ação/gerações/hashes e projeção nativa:Confirmed sócomSatisfied,NotConfirmed sócomUnsatisfied,ausência incompleta/identidade substituída/dados indisponíveis exigemUncertain;escopo cancelado/obsoleto recusa. Renumeração segue identidade,não label/ID numérico. Avaliação independente continua obrigatória;consumo uma vez limpa slots,incerteza preserva barreira de dependência,efeito não conclui tarefa.10testes novos+regressão atualizada,nativeactor/HTTP/observações fixture;sem browser/modelo/SDK tipado real. Público legado/capoff;histórico/repetição/recuperação/privados/nativos/seleção de fatos/qualidade Qwen ainda pendentes.33/55,21/29/13,129/63,not-attested;ver review/selo.


typed-attempt-history:5.1 parcial. Ledger registra resumo e hash do predicado e resultado nativo apenas após avaliação independente aceita; histórico serializado não recria binding ou autorização e não contém literais/URLs/identidades brutas. Checkpoint/restauração e rejeição de campos/resultados forjados verificados em fixtures; ator confirma ausência de mutação em avaliação rejeitada. Literais e referências não são recuperáveis por hash; reconciliação tipada e reentrada privada, repetição, SDK/runtime, qualidade real e ativação permanecem pendentes.33/55,21/29/13,129/63,not-attested.


typed-repetition:5.1 parcial. Gate identifica fingerprint do predicado tipado na admissão e repetição; mudança isolada de predicado não libera ação no mesmo estado. Estado material inclui fatos válidos do controle com identidade nativa, sem epoch nem ID numérico; fixtures verificam alteração de propriedade e invariância de transporte. Sem prova de browser/modelo/SDK real. Reconciliação privada/nativa, runtime, ativação e avaliação real permanecem pendentes.33/55,21/29/13,129/63,not-attested.


typed-bounded-facts:5.1 parcial. Projeção citada de fatos de controle escolhe registros inteiros priorizando objetivo, informa seleção/omissão, preserva objetivo integral e limites; omissão é desconhecida. Identidade nativa e texto de contexto protegido excluídos. Testes em fixture com100 controles e contexto protegido; sem aceite browser/modelo, seleção ideal ou ativação pública. Recuperação/SDK/runtime e demais gates permanecem pendentes.33/55,21/29/13,129/63,not-attested.


typed-recovery-uncertainty:5.1 parcial. Histórico aceita encerramento incerto específico de recuperação independente sem inventar resultado do predicado perdido; ausência continua incompatível com confirmação. Fixture integra finalização e journal adicionando histórico tipado à tentativa já recuperada, sem provar crash tipado público nem reentrada privada.33/55,21/29/13,129/63,not-attested.


typed-recovery-journal:5.1 parcial. Fixture grava tentativa com histórico tipado antes de recriar serviço, reivindica journal e exige observação e avaliações novas antes da finalização; resultado incerto e sem binding ou replay herdado. Histórico montado diretamente em fixture; sem planejamento/modelo/browser ou crash nativo real. Migração de repetição, referências/recursos e integração pública permanecem abertas.33/55,21/29/13,129/63,not-attested.


repetition-migration:5.1 parcial. Journal de repetição tipado novo guarda hashes tipado e legado; registros antigos com histórico tipado reconhecível sem hash legado bloqueiam mesma operação no caminho legado após recuperação. Fixtures cobrem formatos, alteração tipada e hashes inválidos. Registros experimentais sem histórico tipado não são identificáveis; capability pública nunca anunciada. Sem aceite browser/modelo;33/55,21/29/13,129/63,not-attested.


typed-actor-real-sampling:5.1 parcial. Três processos independentes Qwen0.5B pelo ator tipado interno, três cenários públicos conhecidos cada, 48 chamadas de planejamento, zero de nove referências e zero de três processos qualificados; dois casos suspendem e navegação aceita predicado text_appears para URL. Nenhuma ação despachada; não é holdout/browser/entrega. Qualidade reprovada e capacidade pública desativada.33/55,21/29/13,129/63,not-attested.


typed-actor-prompt: experimento de instruções gerais com Qwen0.5B no ator interno, três processos e nove cenários conhecidos, zero referências,57 chamadas, todas as propostas suspensas. Baseline anterior também zero referências, com navegação inadequadamente admitida. Variante revertida; diff e logs preservados. Sem browser/holdout/release, capability tipada desativada;33/55,21/29/13,129/63,not-attested.


typed-first-inference-diagnostic: Qwen0.5B, prompt/schema atuais, três cenários conhecidos, limites256/512, seis respostas JSON completas idênticas por par. Aviso confunde rótulo/destino e é recusado; checkbox usa propriedade não observável e é recusado; navegação prepara predicado texto inadequado. Limite de tokens isolado não corrige amostra. Sem reparo/browser/holdout/release;33/55,21/29/13,129/63,not-attested.


typed-private-reference-shape:5.1 parcial. Rust/TypeScript/schema reconhecem handle opaco exato existente do Electron além de IDs anteriores, com rejeição de formatos inválidos; forma não concede acesso e host continua recusando referência não registrada. Faltam vínculo efêmero, comparação protegida, reentrada e revogação; sem browser/modelo/release.33/55,21/29/13,129/63,not-attested.


typed-observable-schema: variante de schema agrupado por observabilidade testada em fixture e Qwen0.5B, três processos/nove casos conhecidos,27 chamadas, zero referências. Checkbox obteve predicado correto mas ação select incompatível; aviso suspenso e navegação com predicado texto. Variante revertida; sem despacho/browser/holdout/release;33/55,21/29/13,129/63,not-attested.


typed-control-operation:5.1 parcial. Preparação tipada recusa type/select incompatíveis com control_type observado antes de ID/enqueue, mantendo live guard para tipos desconhecidos; fixtures cobrem oito combinações e reparo no ator. Uma rodada Qwen com contexto checkbox adicional: zero de três referências, sem despacho; não é comparação controlada nem aceite real. Sem garantia semântica/browser/holdout/release;33/55,21/29/13,129/63,not-attested.


typed-sdk-window-scope:5.1 parcial. SDK vincula janela em ACK de início com capacidade tipada para storage privado/normal/ausente, preserva proprietário em existing_task e retira vínculo em cancelamento/falha/liberação/stop; retomada usa linhagem própria. Testes de fixture validam contexto e isolamento, sem IPC tipado real/browser/modelo/release nem ativação pública.33/55,21/29/13,129/63,not-attested.


typed-wire-selection:5.1 parcial. SDK envia marcador de contrato somente com capacidade e escopo/observação atuais; parser e handler Rust recusam marcador enquanto gate único de anúncio/seleção estiver false. Sem negociação não há fallback quando gate for habilitado. Testes de fixture; gate desativado até recursos privados/nativos, recuperação/runtime e qualidade real; sem JSONL tipado positivo/browser/release.33/55,21/29/13,129/63,not-attested.


typed-jsonl-isolated:5.1 parcial. Três processos SDK/JSONL/ator Rust passaram em cópia temporária com gate habilitado e roteamento forçado ao provider loopback de fixture; observações e resultado sintéticos, sem ação física. Recibo correlacionado, avaliação independente aceita e segunda recusada. Falhas iniciais de setup preservadas; gate produto false, sem browser/chat/modelo/privados/holdout/release.33/55,21/29/13,129/63,not-attested.


malformed-request-correlation:1.2/9.2 parcial. Parser recupera ID único/limitado de objeto JSON completo com payload inválido e envia erro genérico correlacionado, sem refletir payload; duplicata, JSON incompleto e arrays não recebem ID presumido. Teste serve_stream real e SDK fixture, sem prova combinada SDK/sidecar ou todos transportes;33/55,21/29/13,129/63,not-attested.


typed-browser-isolated:5.1/9.3 parciais. Três processos Electron/CDP/runtime/SDK/JSONL/Rust em página loopback e cópia isolada com gate tipado e roteamento fixture; cada um executou um clique, observou entrega pública e teve efeito e objetivo aceitos. Planner/avaliadores/autorização fixture, sem main/chat/modelo/privados/holdout/release. Falhas de fixture preservadas;216 JS coincidem com rebuild limpo;gate produto false.33/55,21/29/13,129/63,not-attested.


qwen-two-stage-diagnostic: três processos Qwen0.5B, ação e expectativa em inferências separadas, três casos sintéticos de desenvolvimento diferentes mas da mesma família,18 inferências; zero de nove referências. Dois predicados não observáveis recusados e terceiro envelope estruturalmente admissível mas incorreto. Sem bind, despacho, reparo, holdout/browser/release; sem alterar planejador;33/55,21/29/13,129/63,not-attested.
