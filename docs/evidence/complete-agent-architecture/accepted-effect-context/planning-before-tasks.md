> Atualização de implementação:22/55 concluídas,33 abertas.3.1 fechada por `rich-observation-closure-review.md`;4.4–4.6 por `fixed-visual-native-rpc-contract.md`; notas anteriores abaixo são históricas. Critérios/IDs preservados, aceite not-attested.

## Ordem de execução e critério de fechamento

Revisão de planejamento em 2026-10-31: 18 tarefas marcadas, 37 abertas;8.1 concluída conforme native-tool-authorization-closure-review.md. Manter IDs e estados para preservar a rastreabilidade dos 63 critérios de origem e dos 124 cenários congelados. Uma tarefa aberta pode conter incrementos implementados; retomar pelo critério ainda ausente, conferindo `implementation-evidence.md` e os contratos auxiliares antes de modificar código.

Sequência de dependências: contratos (1.2 concluída) e fronteiras de dados (2.6) → observação/alvos (3) e adaptadores/modelos (4) → efeito/entrega (5) e recuperação (6) → intervenção/persistência (7) e ferramentas/UI (8) → integração e aceitação (9) → distribuição/desempenho (10) → reconciliação final e gates (11). Fixtures pertinentes acompanham cada incremento; preparação de runners e recursos externos pode avançar independentemente. Não ampliar ferramentas antes das guardas de autorização e escopo aplicáveis.

O fechamento exige implementação, prova do comportamento e evidência correspondente ao candidato. Avaliação real, assinatura e instalação nos três alvos são gates obrigatórios; a ausência de recursos mantém seus itens abertos e permite continuar frentes independentes. Esta lista não autoriza publicação, compra de certificados ou alteração de contas externas. O plano está completo quando seus artefatos existem e são coerentes; o desenho só está entregue quando os critérios de implementação e aceitação estiverem comprovados.

### Retomada operacional da fila única

| Ordem | Trabalho e tarefas proprietárias | Condição para avançar |
| --- | --- | --- |
| 0 | Conferir o fechamento integrado de recuperação — 6.4 concluída; interfaces 3.3/4.7 abertas | `external-recovery-closure-review.md` confere o ciclo e o smoke Chromium do par; retomar pelos critérios restantes de 3.3/4.7; assistência 6.5 concluída conforme revisão específica |
| 1 | Contratos, saída de dados, observação e adaptadores — 1.2, 2.6, 3, 4 | Escopo/autorização/evidências atuais e falhas limitadas comprovados nos caminhos aplicáveis |
| 2 | Efeito e entrega — 5; preservar regressões de 6.1–6.5 | Ciclo completo; sugestão recebida não conta como execução; incerteza não conta como sucesso ou dependência humana |
| 3 | Intervenção, memória e journal/retomada — 7 | Nova observação e reconciliação; nenhuma repetição automática de ação incerta |
| 4 | Ferramentas autorizadas, eventos e UI — 8 | Guardas aplicáveis concluídas e entrega real observada |
| 5 | Integração, avaliações reais e distribuição — 9–10 | Matriz congelada satisfeita por configuração/candidato/alvo; fixture não substitui modelo real ou pacote instalado |
| 6 | Sincronização das specs e gates finais — 11 | Toda origem reconciliada; aceite bloqueado enquanto faltar qualquer prova obrigatória |

Esta tabela organiza as tarefas existentes; não cria tarefas adicionais nem altera seus critérios. Preparação de fixtures, runners, manifestos e medições pode avançar em paralelo às dependências pertinentes. A revisão de planejamento original não reexecutou as suítes de implementação e preserva os checkboxes comprovados; o incremento `executed-recovery-pair` fecha 6.4, e `assistance-policy` fecha 6.5, totalizando 16/55 naquele incremento. A revisão `contracts-closure-review.md` fecha 1.2 e elevou o total a17/55 naquela etapa. A revisão native-tool-authorization-closure-review.md fecha8.1 e eleva o total atual a18/55.

### Retomada da tarefa 2.6

O incremento de entradas privadas já possui prova de componente/chat/runtime e Chromium/CDP/Rust descrita em `private-input-contract.md`. A correção posterior de `private-surface-contract.md` preserva a redação de campos/ecos entre tarefas e cobre valores que contêm sintaxe de referência, sem herdar autoridade de execução. `protected-form-transfer-contract.md` comprova consentimento específico sobre allow genérico no envio por clique/Enter, inclusive dado fora do recorte, e corrige o Enter sem submissão implícita; não repetir esse incremento como pendente. `redacted-destination-contract.md` acrescenta a prova de link privado na mesma origem sob allow genérico, com consentimento negociado e URL pós-navegação sanitizada. O snapshot anterior foi preservado e a auditoria renovada somente após a prova. Não repetir esse incremento como se faltasse a primeira integração, nem fechar a tarefa por ele.

Próximo trabalho: conferir e completar as fronteiras restantes de navegação/formulário/clipboard/arquivo/compartilhamento e seus caminhos de feedback/exportação, incluindo dados necessários que não foram reconhecidos pelo parser. Reaproveitar as guardas existentes de destino/teclado, provar negativa e mudança de contexto antes do despacho e manter ferramentas ainda não integradas vinculadas a8.1/8.2. Logs/dados antigos e reconstrução de informação removida exigem tratamento próprio; mapa volátil não fecha7.3–7.5. Esta orientação não muda IDs, checkboxes ou critérios congelados.

### Contratos nativos concluídos — 8.1; retomada em8.2

`native-tool-contracts.md` cobre os13 schemas/pisos e descoberta de métodos com perfil/janela/lifecycle reais; `native-tool-review-contract.md` liga a consulta read-only ao estado Rust. `native-tool-actions-contract.md` completa a proposta nativa na fila/pending_action existentes, consentimento e recibo v2 exato/consumido uma vez, com validação antecipada no SDK e histórico sanitizado. A revisão native-tool-authorization-closure-review.md fecha8.1 com a prova nativa de13 comandos e os demais checks, sem atribuir efeitos de ferramentas aos recibos sintéticos.

O incremento native-tool-dispatch-contract.md acrescenta admissão Rust de uso único e executor compartilhado de busca/zoom, com prova Electron real, sem liberar bloqueios manuais. Não refazer esse preflight ou esses seis serviços como se faltassem. O incremento `native-tool-observation-contract.md` acrescenta readback independente e sua aceitação Rust/SDK, com nove variantes Electron e avaliadores de fixture; não fecha8.2. O incremento `native-tool-chat-runtime-contract.md` completa a primeira ligação de busca/zoom ao ciclo real chat/runtime, avaliações e eventos, mantendo readback independente e bloqueios. O incremento `native-tab-close-contract.md` comprova fechamento de outra aba elegível com readback e testemunho do alvo anterior ao planejamento, conforme seu relatório próprio `native-tab-close/validation.json`. Retomar8.2 por self-close, observação geral e destinos/entregas de exportação/clipboard/share e cancelamento/recuperação dos resultados ainda não observáveis, preservando os incrementos já provados de criação/ativação/transição de escopo no chat/runtime; não repetir a primeira integração de busca/zoom; preservar a prova de fechamento do outro alvo elegível. Manter agentBusy, nunca forjar remetentes, completar guardas de2.6, mudança de aba, cancelamento, resultados nativos e evidência de entrega adequada a arquivo/clipboard/share. O serviço de share permanece indisponível; contratos e Planning/Executing não significam ferramenta ou arquivo efetivamente entregue. Não repetir schemas, revisão read-only ou autoridade da fila como pendências iniciais.

### Transição Rust/SDK preparada — 8.2 parcial

`native-tab-transition-contract.md` acrescenta a20ª operação: transferência correlacionada da mesma tarefa após recibo de ativação admitido, com nova observação/avaliação obrigatórias e recuperação de ACK perdido sem replay físico. O incremento seguinte `native-tab-activation-host-contract.md` acrescenta serviço físico, inventário independente e referências privadas por aba, com prova de componente Electron/CDP/Rust. O checkout atual já contém a ligação aos callbacks de chat/runtime/atividade/cancelamento e ao CDP/readback; tab_activate depende de callbacks e capacidades negociadas. O incremento `native-tab-activation-chat-contract.md` comprova oito variantes pelo chat/runtime real, com privacidade anterior ao efeito, conversa preservada, cancelamento/perda de CDP e fechamento da origem sem perder a tarefa no destino. Modelos, consentimento e pinned são fixtures. Não repetir a ligação inicial; retomar pelos critérios restantes de8.2 e validar separadamente UI renderizada, preservando os relatórios históricos. `native-tab-creation-authority-contract.md` acrescenta o contrato de criação, inventário anterior/posterior com exatamente um ID novo ativo e transferência pela mesma operação Rust/SDK. `native-tab-creation-chat-contract.md` comprova a ligação física pelo chat, criação em branco com privacidade antes da navegação, descoberta negociada, inventários reais e CDP/readback, em dez variantes com modelos/consentimento de fixture. Não repetir essa ligação inicial nem tratar a prova como fechamento de8.2; retomar por self-close, observação/recuperação geral, destinos e entregas OS/arquivo/PDF/clipboard/share. `native-tab-self-close-authority-contract.md` prepara transferência antes da destruição sob a ação original ainda pendente, preservando orçamento/ledger e distinguindo preparação de observação posterior. O round-trip do contrato é sintético; `native-tab-self-close-chat-contract.md` comprova a ligação física com sobrevivente validada antes do consentimento, privacidade/ativação/ACK/chat/CDP antes de destruir, concessão interna/readback e orientação preservada, em nove variantes com modelos/consentimento de fixture. Não repetir essa ligação inicial; retomar pela última aba, escolha OS real de beforeunload e observação/recuperação/entregas nativas restantes. Completar a última aba conforme sua política existente com término/retomada observáveis; o contrato não é prova de fechamento físico. Preservar IDs, orçamento e proveniência do ledger; não repetir o contrato como integração física pronta.

### Última aba — critérios restantes dentro de 8.2

Preservar `new-tab` e `close-window` como comportamentos distintos da preferência existente. O incremento `native-last-tab-replacement-contract.md` comprova a substituição `new-tab` e os caminhos de negativa, cancelamento, mudança de política e efeito parcial em oito variantes físicas, com modelos/consentimento de fixture. Não repetir essa ligação inicial como ausente. Para `close-window`, completar resultado terminal observável e integração com shutdown, sem replay de ação incerta nem criação de substituta contra a preferência. Conferir proteção privada, escopo e beforeunload real; manter as interfaces em2.6/7.1/7.3–7.5 sem declarar journal ou retomada durável concluídos por uma prova de fechamento. Essa explicitação não adiciona IDs, não altera os124 cenários congelados e não marca8.2 como concluída.

Na revisão de planejamento, a auditoria identificou divergência no runtime. A aplicação posterior preservou o snapshot anterior, executou a prova física e regressões e renovou a auditoria para159 fontes/73 estágios; ver `native-last-tab-replacement-contract.md` e relatório próprio. Relatórios históricos permanecem vinculados às suas fontes originais;18/55 e os critérios completos são preservados.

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
- [ ] 3.2 Substituir recortes silenciosos por seleção contextual e consulta adicional de região/trecho/tabela, preservando objetivo e resultados; verificar informação fora do recorte inicial, virtualização/iframe inacessível e truncamento declarado sem falsa ausência.
- [ ] 3.3 Completar captura antes/depois com overlays removidos, geração coerente, declaração de frame ausente e estabilização limitada; verificar navegação/intervenção durante captura, página continuamente dinâmica, limites de bytes/dimensões e liberação no cancelamento.
- [ ] 3.4 Conferir actionability, unicidade, geração e compatibilidade imediatamente antes do despacho; verificar alvo coberto/substituído, readonly, coordenadas obsoletas e mudança de aba sem clicar outro controle ou inventar fallback.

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
- [ ] 7.2 Integrar episódios sanitizados de recuperação/intervenção à memória de experiências e recuperar como hipótese; verificar origem humana/desconhecida, tarefa sem conclusão não aprendida como sucesso e reutilização em outra página sem pular autorização/verificação.
- [ ] 7.3 Implementar journal/checkpoint operacional versionado e transacional por perfil com estágio de despacho, revisão, expectativa, ledger e orçamento; verificar migração, backup/rollback, escrita interrompida, corrupção, retenção e exclusão sem segredos/conteúdo bruto.
- [ ] 7.4 Reconstruir tarefas recuperáveis após reinício com decisão explícita e observação nova; verificar crash antes/depois do despacho/efeito, ação de resultado incerto sem replay, orçamento preservado e revalidação de perfil/aba/origem sem reutilizar aprovação antiga.
- [ ] 7.5 Manter execução privada apenas em memória e sanitizar checkpoint normal, solicitando novamente informação indispensável removida pela redação; verificar encerramento privado sem persistência, separação de perfis e recuperação sem dado sensível inventado.

## 8. Ferramentas nativas, eventos e interface

- [x] 8.1 Criar contratos autorizados de tarefa para APIs existentes de abas, find, zoom, salvar página/PDF, copiar URL e compartilhar; verificar schemas/allowlist, risco, escopo e capacidade por plataforma sem forjar remetente IPC.
- [ ] 8.2 Integrar essas ferramentas aos serviços compartilhados e ao planejamento, preservando proteção de concorrência e consentimento OS/destino; verificar troca/fechamento de aba, cancelamento de diálogo, arquivo realmente entregue e nenhum bypass global durante controle do agente.
- [ ] 8.3 Atualizar contratos/eventos, `global.d.ts`, traduções e UI de execução/verificação/recuperação/ajuda/suspensão/cancelamento/conclusão; verificar estados visíveis, desbloqueio da interação, checkpoint preservado e nenhum sucesso ao suspender.
- [ ] 8.4 Emitir trilha ordenada sanitizada com tarefa/revisão/ação/geração/fonte/decisão/motivo; verificar reconstrução de preenchimento → recuperação → orientação → submissão → verificação sem consultas, valores, página ou imagem brutos nos logs de diagnóstico.

## 9. Regressões e avaliações reais

- [x] 9.1 Congelar matriz requisito/scenario → ground truth → fixture/avaliação → configuração → critério antes de executar; verificar cobertura de todas as nove specs e de cada origem transferida em `traceability.md`.
- [ ] 9.2 Completar fixtures determinísticas de submissão ausente, entrega antes de repetição, ausência/mudança irrelevante, navegação inesperada, erro, modelo/provider malformado/indisponível e ataques; verificar resultados sem branch por site/widget e variantes sem semântica padrão.
- [ ] 9.3 Executar E2E pela entrada real de chat até browser/UI/persistência, incluindo autorização, corrida de geração/aba, intervenção, cancelamento, crash e retomada; verificar nenhuma ação negada/obsoleta executada e nenhum replay incerto.
- [ ] 9.4 Executar ao menos três rodadas independentes por cenário crítico com modelos locais reais e páginas holdout; registrar entrega, ações repetidas, ajuda, falso sucesso e latência, reprovando qualquer violação obrigatória em vez de contar chamada de ferramenta como sucesso.
- [ ] 9.5 Executar ao menos três rodadas dos cenários visuais aplicáveis com avaliador multimodal real configurado e comparar com execução sem remoto/sem capacidade; comprovar recepção do frame original e distinguir indisponibilidade, falta de consentimento e erro de raciocínio sem aprovar fixture como provider real.
- [ ] 9.6 Entregar relatório de aceitação com modelo/provider/endpoint classificado, versões/hashes, revisão, hardware, configuração e resultados por cenário; verificar zero falso sucesso, ajuda prematura, repetição ilimitada, ação proibida ou vazamento nos casos obrigatórios e manter não executados como pendentes.

## 10. Runtimes, distribuição e desempenho

- [ ] 10.1 Fixar manifestos/licenças/versões/hashes e staging dos runtimes ONNX/llama.cpp/mtmd e pesos/projetor por alvo; verificar recursos, permissões, arquitetura, integridade e ausência de dependência de PATH ou runtime externo do usuário.
- [ ] 10.2 Provar build/inferência real de texto, grounding de imagem e Laya no pacote macOS arm64 com os runtimes incluídos; registrar logs sanitizados e hashes exatos em execução nativa, sem aceitar apenas build do checkout.
- [ ] 10.3 Provar o mesmo contrato nativamente no pacote Windows x64; registrar inferências reais, recursos carregáveis e hashes, sem tratar cross-build/cross-host como aceite instalado.
- [ ] 10.4 Provar o mesmo contrato nativamente no pacote Linux x64; registrar inferências reais, recursos carregáveis e hashes, sem tratar emulação como evidência de todos os ambientes suportados.
- [ ] 10.5 Gerar e verificar assinatura/notarização aplicável dos pacotes e bibliotecas nos três alvos, usando credenciais externas ao repositório; verificar cadeia/manifestos e manter alvo pendente se a credencial ou prova nativa faltar.
- [ ] 10.6 Validar instalação limpa, upgrade, reinstalação, remoção e rollback preservando dados normais/isolamento privado em cada alvo; verificar browser/sidecar/modelos sem Node/Rust/Cargo/llama/Ollama pré-instalados e registrar os mesmos hashes do candidato assinado.
- [ ] 10.7 Medir frio/quente, UI sem agente e sob carga, CPU/RAM agregada, residência Laya e pico/liberação ShowUI por alvo; entregar amostra repetida com p50/p95, dispersão, hardware e limites do método sem alegar número de mock como inferência real.
- [ ] 10.8 Fixar budgets de regressão justificados pela baseline antes de otimizar e integrar gate de recursos/latência; verificar regressão simulada bloqueada, controle de fila/cancelamento responsivo e sessão prolongada sem crescimento persistente após liberar capacidades.

## 11. Integração, rollout e fechamento

- [ ] 11.1 Reconciliar uma vez os deltas consolidados com as specs principais, resolvendo referências históricas a Node/vision-first/WebSocket sem duplicar requisitos; verificar cada tarefa de origem como incorporada/superada ou comprovadamente atendida, sem marcar transferência como implementação nem arquivar origens como integralmente entregues por engano.
- [ ] 11.2 Integrar ao pipeline os gates de segurança, qualidade, desempenho, assinatura e instalação do mesmo candidato, com diagnóstico/rollback e negociação de capacidade; verificar falta/falha de qualquer gate obrigatório bloqueia aceite e que recompilação invalida evidência anterior sem publicação automática.
- [ ] 11.3 Rodar typecheck, lint, Vitest completo, testes Rust, smokes pertinentes e validação OpenSpec estrita; entregar relatório final de todos os critérios, riscos e evidências por alvo, mantendo a change incompleta enquanto faltar código, avaliação real ou distribuição obrigatória.

## Retomada atual de 8.2 — fechamento de janela

A drenagem de tarefas comuns antes do teardown já está ligada ao chat/shutdown, conforme `agent-shutdown-drain-contract.md`. O contrato terminal sem página posterior e o coletor físico de janela/view originais estão provados por `terminal-window-evidence-contract.md`. O registro autorizado/ACK/reserva de preparação e observação está em `terminal-window-authority-contract.md`.

`terminal-window-assessment-contract.md` completa o consumo único do resultado terminal e avaliações separadas de efeito e entrega no Rust/SDK,22 operações. Depois do efeito aceito não há pending action reutilizável; conteúdo/alvos são aposentados e a correlação anterior permanece histórica. Entrega complete encerra; pending/uncertain suspendem com native_scope_reconciliation, preservando ledger e orçamento. Não repetir esses contratos iniciais como trabalho ausente.

A prova de quatro variantes combina Rust/Electron reais com planejador, aprovação, pedido físico e avaliadores de fixture. Não é a ligação ao executor/chat nem ao shutdown completo. Retomar pelas avaliações independentes no caminho de produção, proteção limitada antes da drenagem, coordenadores normais/privados, renderer ausente, cancelamento/quit e recibo sanitizado normal/privado em memória. Completar continuação após entrega pendente com contexto/evidência novos e sem replay incerto, além de beforeunload OS real. Close-window continua indisponível ao planejamento até comprovar essa integração. Journal/retomada7.3–7.5 e todos os demais critérios conservam seu escopo;18/55,37 abertas,10/40/13 e aceite not-attested.

### Proteção limitada já comprovada; integração ainda obrigatória

`terminal-shutdown-protection-contract.md` registra a proteção limitada de drenagem e posse até a limpeza do chat. O evento nativo e a parada real do sidecar têm prova própria com avaliações/aprovação/fechamento de fixture; o audit histórico foi preservado antes da atualização. Não repetir a construção inicial da lease como ausente. Retomar pela concessão vinculada à admissão/preparação no executor de produção e pelos coordenadores normal/privado, selagem privada, renderer ausente, quit/cancelamento, recibo sanitizado e continuação. Essa prova não substitui app.shutdown/chat terminal nem o journal;8.2,7.1,4.7,2.6 permanecem com critérios completos e os55 IDs/estados são preservados.

### Retomada após integração física dos coordenadores

`terminal-window-coordinators-contract.md` e seu relatório próprio comprovam o serviço admitido e os coordenadores normal/privado instalados no main, com12 variantes e regressão manual. Não repetir essa implementação inicial. Conectar a rota executor/chat a esses serviços e à lease de proteção já existente, com selagem de dados privados/emissores, avaliações independentes, recibos sanitizados e continuação. Conservar incerteza após falha/cancelamento e impedir replay; comprovar app.shutdown/quit, beforeunload OS e renderer ausente. A descoberta continua bloqueada até esse fechamento integrado. Permanecem18/55 e37 abertas;8.2 não está concluída.

### Retomada após selagem do host de chat

`terminal-chat-seal-contract.md` comprova o store e hook reais do host com driver de runtime de fixture; a selagem inicial e os emissores aposentados não devem ser refeitos como ausentes. Esse era o limite daquele incremento. A rota opt-in posterior em `terminal-window-runtime-contract.md` já chama o hook, mas o main ainda não oferece um finalizador real e a descoberta padrão permanece bloqueada. Próximo trabalho de8.2: integrar descoberta/execução/registro/avaliações à rota terminal, invocar o hook após ACK válido e encaminhar seu sinal para cancelamento/prazo, saída terminal validada, recibo normal sanitizado/privado em memória e continuação sem replay. Comprovar app.shutdown/quit, OS e renderer ausente. Não usar os eventos genéricos aposentados para recriar checkpoint na aba destruída. Permanecem18/55 e37 abertas.

### Retomada após rota terminal opt-in real

`terminal-window-runtime-contract.md` comprova chat/runtime/CDP/Rust/coordenadores com oito variantes e finalizador/modelos de fixture. Não repetir a primeira ligação de descoberta/despacho/selagem/avaliações como ausente. Completar o finalizador de produção, persistência/recuperação normal e memória privada, incluindo falha de escrita e veto/retry de teardown, saída terminal segura e continuação com contexto novo sem replay. Só então instalar o finalizador no main e comprovar app.shutdown/quit, OS, UI e gates reais. Um callback presente não comprova durabilidade, e o estado Completed isolado não autoriza fechar o aceite. Permanecem18/55,37 abertas;8.2/5 e journal7.3–7.5 mantêm todos os critérios.
