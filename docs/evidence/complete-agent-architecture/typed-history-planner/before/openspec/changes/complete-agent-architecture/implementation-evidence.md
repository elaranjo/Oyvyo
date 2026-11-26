# Evidências de aplicação — complete-agent-architecture

## Revalidação inicial

A baseline atual é `e312355`, branch `development`. Os únicos arquivos sujos no início eram os artefatos desta proposta e os avisos de incorporação nas três changes de origem; nenhum código de implementação estava alterado.

| Área | Proprietário atual | Estado inicial | Evidência de aceite necessária |
| --- | --- | --- | --- |
| Entrada e escopo | main/chat.ts, window_context_registry.ts | implementado/parcial; runtime real ligado | E2E de chat/perfil/aba/corridas |
| Estado/permissões | sidecar main.rs, core action/state/types | implementado/parcial | contratos + cenários negativos + modelos reais |
| Imagens | browser_task_runtime.ts, rust_sidecar_client.ts, providers.rs | preferência global não propagada ao envio | política por perfil e inspeção de payload antes de transporte |
| Observação | TASK_OBSERVATION, PageUnderstandingService | parcial, caminhos ainda separados | observação rica consumida pelo runtime e consulta adicional |
| Conclusão/recuperação | assessEffect/assessCompletion, help_is_eligible | implementado/parcial | requisito pendente, entrega, repetição e ajuda com ground truth |
| Persistência | memória Rust + mapas de tarefas/chat | resumos persistidos não reconstruem execução | journal/crash/retomada sem replay ou consentimento antigo |
| Distribuição | staging + release-validation workflow | provas nativas/assinaturas incompletas | candidato exato, três alvos, instalação limpa e assinaturas |

Os resultados históricos (897 testes TS, 122 Rust e smoke local) pertencem à consolidação; não representam execução desta change. `acceptance-matrix.json` congela os cenários normativos com ground truth e inicia todos como não executados.

## Critério de marcação

Tarefa só é marcada quando todo seu comportamento e sua verificação são comprovados. Código presente, teste simulado ou transferência de origem não substituem aceite real. Esta evidência será ampliada com resultados e limitações ao longo da implementação.

## Segurança de imagens — primeiro incremento (2026-10-29)

- **2.1 concluída:** `AgentDataPolicyService` mantém preferência por perfil e partição, padrão negativo, sem herdar a preferência global ou de contexto persistente em janela privada. O IPC resolve o caller e revalida a autorização antes da atualização; o chat fornece política atual e assinatura de invalidação ao runtime. A revisão é nova a cada atualização e não é restaurada como autorização de tarefa após reinício.
- `chat_image_exposure.test.ts` percorre `handleChatInput` e o runtime real até `completion-triage=visual_needed`, com preferência global legada positiva e preferência do perfil negativa. Afirma observação e triagem executadas, nenhuma captura, nenhuma chamada visual e nenhuma confirmação da tarefa. Browser/modelos/sidecar são fixtures nesse teste: ele prova o encadeamento da política, não qualidade real do modelo nem aceite E2E nativo.
- `agent_data_policy.test.ts` cobre isolamento entre perfis/privado, persistência apenas da preferência, nova revisão no carregamento, revogação publicada antes de disco e falha fechada.
- Trabalho parcial de **2.2/2.3**: cliente exige capacidade `providers.image-exposure.v1` e envelope autorizado do mesmo perfil; Rust rejeita envelope ausente/negativo antes do provider. O cancelamento percorre AbortSignal → protocolo Cancel → flag atômica → transporte HTTP assíncrono cancelável, sem redirects automáticos. `guardedImageRequest` revalida página/escopo/política/provider/endpoint antes de envio, durante espera e após resposta. Corrida real do runtime confirma que frame obsoleto não é reenviado para reparar saída malformada, permitindo avaliação nova com geração atualizada.
- **Ainda não concluídos 2.2/2.3:** falta classificação comprovada de processamento local/remoto e aceitação completa de todas as mudanças de configuração/origem. Esses itens permanecem abertos.
- Validação deste incremento: `npm test`: **914 testes, 139 arquivos, todos passaram**; `npm run typecheck`: passou; `cargo test -p oyvyo-agent-sidecar --locked`: **94 passaram, 1 ignorado** (o ignorado não conta como aceite real). Os logs temporários estão em `/tmp/oyvyo-complete-agent-{full-tests,typecheck,rust}.log`; são evidência local desta execução, não um relatório portátil ou gate do candidato final.

## Pré-requisitos compartilhados — 1.3 concluída

`prerequisites.json` registra proprietários e hashes das cinco filas compartilhadas, estado declarado das tarefas e recursos necessários. A inspeção do host confirma macOS arm64 e artefatos locais Qwen/ShowUI/Laya (presença e tamanho, sem tomar isso como inferência/qualidade). A consulta GitHub retornou zero secrets no escopo do repositório e zero runs do workflow de release; isso não demonstra ausência de secrets de organização/environment. Há zero identidades válidas de codesigning no keychain consultado. Os runners de Windows/Linux são declarações do workflow, sem execução atestada. Assinatura, provider real e instalação nativa continuam gates abertos; registrar suas dependências não os conclui.

## Autorização contextual — 2.4

- Rust classifica ativação considerando objetivo, efeito proposto (apenas para aumentar risco), controle atualmente focado, tipo nativo, formulário, campos e destino. Clique em botão genérico e Enter em compra/exclusão/envio/pagamento exigem consentimento; Enter sem contexto conhecido também exige confirmação. A seleção pelo modelo não concede autorização.
- DOM/CDP fornece `interactionContext`, o cliente o serializa e o protocolo valida limites e rejeita campos de autoridade desconhecidos. A capacidade `agent.contextual-permissions.v1` é obrigatória para iniciar automação; sidecar antigo não faz fallback silencioso para a política anterior.
- Precedência aplicada: deny → allow → ask explícito → decisão padrão. Uma regra ask anteriormente ignorada para ação reversível agora é respeitada. Parsing de host usa URL normalizada: regra de hostname também cobre portas alternativas, enquanto porta explicitamente configurada restringe a regra àquela porta; mudança de scheme/porta conta como outro destino para a classificação de saída. Credenciais no URL não falsificam hostname.
- Testes core cobrem compra/exclusão/envio por botão/Enter, campos de cartão, busca GET legítima, Enter desconhecido, “Passagens”, acentos em português, hints de busca que não anulam risco, precedência e regras de host/porta. Teste de serviço Rust percorre provider HTTP de fixture → parsing → risco sensível/ask → estado WaitingApproval → rejeição de resultado sem autorização → negativa correlacionada → ação descartada. Isso prova a política/estado; não é avaliação de modelo real.
- Smoke Electron/CDP verifica extração real de formulário POST, foco, destino e autocomplete cc-number. O smoke amplo também passou com Qwen/ShowUI reais e planner/avaliador remoto de fixture; não conta como avaliação multimodal externa real, calibração Laya, pacote assinado ou aceite multiplataforma.
- Validação mais recente: **914 testes TS**, **131 testes Rust passaram + 1 ignorado**, typecheck passou, lint sem erros (15 avisos preexistentes). Build e smoke são registrados separadamente após término; não fecham as tarefas 9/10/11.

## Matriz de aceitação — 9.1 concluída

Os 124 cenários das nove specs têm gatilho e ground truth conferidos diretamente no texto normativo, fixture planejada única, configuração definida, critérios obrigatórios e tarefas proprietárias. Cobertura bidirecional registra os 63 itens de origem e as 55 tarefas. Um hash congela o ground truth preservado da primeira matriz. A definição distingue contrato, integração de browser, inferência local real, multimodal real, ausência de remoto/capacidade e cada alvo nativo assinado. Todas as execuções de aceite continuam `not-run`: os testes de contrato e smokes deste incremento não foram promovidos a aceite real.

`node src/scripts/verify_agent_acceptance_matrix.cjs` passou (124/63). Seis adulterações independentes foram recusadas: ground truth enfraquecido, cenário duplicado, origem sem cenário, cenário removido, spec com hash obsoleto e configuração inexistente. O verificador valida planejamento e emite explicitamente `acceptance=not-attested`.

Build de produção e smoke Electron/CDP também passaram com o novo runtime e os modelos locais Qwen/ShowUI. O avaliador multimodal do smoke é fixture. Esses resultados não comprovam assinatura, instalação nativa, calibração ou qualidade de provider real e não fecham os gates 9.4–9.6 e 10/11.

## Fallback de triagem — 4.2 concluída (2026-10-29)

Laya ausente, aquecendo/not-ready, timeout, circuito aberto, erro, score insuficiente ou branch inconclusivo não tornam screenshots obrigatórios. O runtime usa avaliação independente de texto/estrutura, mantendo objetivo, expectativa, limitações e histórico; se o raciocínio local e o externo textual continuam inconclusivos e há imagem autorizada/capacidade de transporte, executa uma única rodada visual adicional para a mesma avaliação. A rodada visual preserva ação, revisão e geração, sem consumir novamente o resultado operacional nem repetir a ação. Visão explicitamente indicada continua exigindo frame original; se falta autorização/evidência, o efeito fica incerto. O gate não pede ajuda.

O contexto da triagem de conclusão agora inclui entrega esperada, ações recentes e limitações explícitas de texto/campos/viewport. Efeito e conclusão rejeitam citações de pixels em respostas que receberam apenas texto. A mensagem sobre presença do frame anterior também reflete se ele foi realmente anexado à requisição.

Validação: **924 testes TS passaram** (139 arquivos); typecheck e build passaram; lint sem erros (15 avisos preexistentes). Os dez novos casos verificam ausência/not-ready/defer/timeout/circuito/erro/uncertain, escalada visual com frame original e consumo único, citações visuais inventadas em texto, evidência contraditória e ausência de ajuda prematura. Os testes existentes de grounding agora declaram explicitamente o objetivo de dois controles e o segundo passo pendente, evitando depender de uma proposta finish tardia para manter o primeiro passo aberto.

O smoke Electron/CDP foi ampliado e passou com um segundo ciclo completo de ação → efeito → entrega com triagem not-ready e consentimento remoto falso: zero capturas, zero requisições visuais e um único clique confirmado. Qwen e Chromium são reais; o provider de planejamento/avaliação externa continua sendo fixture declarada. Também passaram os fluxos existentes de SPA, autocomplete, calendário readonly e grounding ShowUI real. Isso prova integração/fallback, não calibração Laya, eficácia de modelo remoto real nem aceite 9.4–9.6.

## Calibração real e qualificação — 4.3 concluída (2026-10-29)

O teste opt-in `matches_the_node_reference_on_the_pinned_local_bundle -- --ignored --nocapture` passou com o bundle real e o ONNX Runtime nativo 1.30.0. O teste padrão continua opt-in: esta é evidência da execução específica, não remoção da anotação ignore nem aceite de distribuição.

O corpus foi gerado no Chromium nativo, com 48 páginas sintéticas autorais, 96 frames com hashes, observações reais e ground truth congelado antes da inferência. Há 24 casos de desenvolvimento e 24 holdout, metade em português, incluindo texto suficiente para confirmar/refutar, mudança irrelevante, efeito apenas em pixels, recorte parcial e contradição. Builders compartilhados em `verification_evidence.ts` fornecem as mesmas perguntas/estados usados no runtime, sem algoritmo de triagem duplicado no harness.

Foram executadas **288 chamadas ONNX reais**, em seis processos novos: três rodadas por split, para 96 entradas caso/gate únicas. O desenvolvimento escolheu os cortes antes de executar holdout. Relatório em `docs/evidence/complete-agent-architecture/laya-calibration/run-1793319780289/report.md`, dados completos/proveniência/hashes em `report.json`, `metadata.json`, `audit.json` e `predictions.ndjson`. Verificador: `node src/scripts/verify_laya_calibration.cjs`.

Resultado: desenvolvimento 69/144 desacordos (47,92%); holdout 60/144 (41,67%). Houve 126 escolhas indevidas de suficiência textual nas 288 chamadas; são erros da triagem, não ações executadas ou tarefas concluídas. Os scores ficaram entre 0,0003 e 0,2857. Nenhum corte conservador pré-definido (0,90–1,0) reteve amostras, logo **nenhum limiar ativo foi qualificado**. Zero amostras retidas não prova zero erro. Latência observada p50/p95: 1327/2207 ms; 48 chamadas atingiram o limite de 512 tokens. O relatório explicita interferência de testes TS em parte das medições, cache potencialmente quente e limites do corpus controlado; não é baseline isolada de desempenho de release.

Em consequência, `LAYA_VERIFICATION_POLICY` mantém os gates de efeito/conclusão consultivos, com limite diagnóstico 1,0 e sem limiar ativo qualificado. Até score artificial 1 e override de configuração continuam `applied=false`, preservando a proposta para diagnóstico. Laya permanece residente; o raciocínio independente e a autorização continuam obrigatórios. Testes de replay foram ajustados para contar eventos sintéticos, sem apresentar tempo de modelo simulado como desempenho real. Estes dados não qualificam os outros gates do Laya nem substituem avaliações de autonomia/provider e pacotes nativos.

A validade está ligada ao hash do builder, perguntas, corpus, revisão do modelo, runtime e binário usados. Modificações nessas entradas exigem revalidação da calibração durante o aceite final. Após a extração dos builders e a política consultiva: **926 testes TS passaram**; typecheck, lint (zero erros/15 avisos), build e smoke Electron/CDP passaram. O smoke continua com planner/avaliador remoto de fixture declarada; calibração Laya e paridade usam modelo ONNX real.

## Capacidade efetiva e autorização no sink — 4.1 e 2.2 (2026-10-29)

`provider_egress.rs` classifica o destino real do adaptador e aplica `ImageTransferAuthorization` no ponto de transporte, antes de construir corpo e a cada tentativa. APIs fixas são remotas; Ollama é processamento não comprovado, inclusive em loopback. Só os workers nativos controlados são classificados como locais. Nome de provider/modelo, API key e endereço local não concedem consentimento. O sink limita contexto a quatro mensagens system/user, 16 KiB de texto e 5 MiB de texto/par base64; o protocolo limita schema/proveniência. Proteções completas de segredos/finalidade permanecem em 2.6.

`model_capabilities.rs` registra papéis nativos fixados e disponibilidade do processo. Qwen é textual; ShowUI recebe imagem para grounding; Laya é triagem. Nenhum vira avaliador geral de pixels por aceitar texto/descrição. Providers configurados precisam completar três sondas sintéticas de comparação/contagem de retângulos aleatórios, com frames originais e nonce. Só então recebem prova de capacidade básica, ligada ao perfil/revisão/provider/endpoint/modelo, válida por 120 s com limite monotônico e registry de 64 metadados, sem imagens. Resultados negativos têm janela curta. Prova ausente, inventada, expirada ou incompatível impede o transporte de frames da tarefa.

O cliente confere identidade/tipos/papéis/validade antes de serializar frame privado. O runtime consulta a capacidade antes da captura de avaliação e mantém caminho textual sem sondas para modelo frio quando texto basta. Captura pré-ação usa somente prova já em cache; na primeira demanda visual sem prova prévia, a ausência de frame anterior é declarada. `providers.image-egress.v2` e `models.effective-capabilities.v1` impedem negociar silenciosamente um caminho antigo sem essas garantias. Restart limpa o cache do cliente. Cancelamento atravessa descoberta e avaliação por AbortSignal → Cancel → flag atômica → future HTTP, sem conceder prova após interrupção.

Testes Rust inspecionam os PNGs e perguntas efetivamente recebidos por servidor HTTP de fixture, exigem três respostas corretas, recusam coordenadas como raciocínio visual, verificam perfil/revisão/modelo/endpoint/validade, autorização ausente/negativa, prova fabricada, cancelamento em voo, ausência de conexão posterior e limites de contexto. Testes TS recusam identidade obsoleta e modelo sem papel adequado antes de serialização/captura, cancelam descoberta antes de qualquer frame privado e preservam tarefa textual sem sondas. O smoke no Chromium confirma decoder PNG nativo, três sondas antes de dois envios de avaliação, reutilização da prova, papéis embarcados e zero sondas/frames com preferência falsa.

Esta evidência comprova contrato e integração com endpoint de fixture. As sondas definem capacidade básica da API; não medem precisão geral nem qualificam um modelo remoto real para produção. A aceitação de raciocínio visual real continua em 9.5 e a convergência de políticas/configuração/origem em 2.3. Contrato detalhado em `model-capability-and-egress-contract.md`.

Validação deste incremento: **140 testes Rust passaram, 1 opt-in ignorado**; **935 testes TS passaram**; typecheck, lint (zero erros/15 avisos), build e smoke Electron/CDP passaram. A paridade Laya real e a calibração anteriores permanecem artefatos históricos ligados aos hashes registrados; 11.2/11.3 exigem validação do candidato final.


Na revisão de 4.1, a descoberta de capacidade também passou a observar cancelamento do chat, escopo e sequência de intervenção humana pela guarda de requisição. O teste cancela a tarefa com descoberta em espera, confirma abort imediato da chamada e ausência de captura, avaliação privada, fallback de modelo ou ajuda posterior. A observação da capacidade gera somente diagnóstico sanitizado de tipo de evidência/disponibilidade/classe de processamento; prova opaca e endpoint bruto ficam fora da trilha.

Ponto de retomada para 2.3: configurações de provider/modelo/endpoint ainda usam o cache global de settings, enquanto o grant de imagens é por perfil. Conferir a propagação de invalidação entre perfis/janelas quando uma configuração global muda, além do cancelamento já implementado no fluxo do perfil atual. Esse item permanece aberto; as tarefas 2.2/4.1 não afirmam convergência completa de configuração ou proteção geral de segredos.


## Invalidação de configuração entre perfis — 2.3 (2026-10-30)

`applyAgentSettings` agora compara provider, endpoint Ollama, roteamento embarcado, todos os papéis de modelo e credenciais antes de substituir o cache global. Mudança pertinente publica a invalidação sincronamente, antes da primeira espera de persistência/reconfiguração. `AgentDataPolicyService.invalidateModelConfiguration` rotaciona revisões de todas as partições carregadas e notifica as assinaturas de execução, preservando o booleano de consentimento e sem gravar preferências de outro perfil. Assim, uma janela de outro perfil não conserva uma autorização de avaliação vinculada à configuração anterior. Atualização apenas de idioma/simulação na função global não invalida a configuração do modelo.

Os testes novos usam a função real de aplicação de settings, o serviço real de política e a guarda real de requisição: dez variantes de configuração, perfis distintos e partição privada, cancelamento de transporte travado, nenhum segundo despacho com revisão antiga e rejeição de sucesso tardio que ignora cancelamento. Testes do runtime ativo passam getters/assinaturas reais e devolvem uma avaliação visual válida depois de mudança global, revogação ou navegação para outra origem; a avaliação antiga não chega como evidência visual ao core. Para navegação, uma avaliação posterior pode usar observação nova — não se proíbe continuar a tarefa autorizada, mas não se reenvia o frame antigo.

A guarda de página verifica escopo/observação antes e depois e monitora a espera a cada 50 ms; revisão de política cancela por assinatura. O AbortSignal percorre o cliente privado e o transporte cancelável Rust, cujos testes de cancelamento e ausência de retry já estão registrados na seção anterior. Bytes já transmitidos não são retratáveis. Não houve chamada a provider externo real nesta validação.

Validação: 952 testes TS passaram na suíte completa, incluindo as três variantes de invalidação do runtime. Typecheck passou e lint terminou com zero erros e os 15 avisos existentes. Logs locais: `/tmp/agent-config-full-tests.log`, `/tmp/agent-config-typecheck.log`, `/tmp/agent-config-lint.log`. O ponto de retomada anterior de 2.3 foi resolvido por este incremento; a proteção geral de finalidade/segredos permanece em 2.5/2.6.


## Fronteira de autoridade no raciocínio — incremento de 2.5 (2026-10-30)

`reasoning_authority.rs` define uma política fixa do host em papel system para os adaptadores textuais e visuais e workers nativos. A política declara DOM, campos, rótulos, URLs, pixels, resultados de ferramentas, respostas anteriores de modelo e experiências como evidência sem autoridade para alterar objetivo ou conceder consentimento. A composição preserva papéis e não duplica a política numa segunda aplicação. Nos payloads Anthropic/Gemini ela usa o campo nativo system/systemInstruction; frames ficam exclusivamente na mensagem de dados. O limite de contexto fornecido pelo chamador continua aplicado antes do acréscimo dessa mensagem fixa, sem conteúdo de usuário.

O planejador Rust agora serializa conteúdo observado, controles, campos, histórico/ledger e experiências em strings JSON completas, limitadas depois do escape. Texto observado não consegue encerrar o campo e inserir um cabeçalho de tarefa ou outra mensagem. O protocolo/parser existente continua aceitando apenas proposta de ação: testes novos recusam objetivo, instrução, perfil/tarefa e aprovação/preferência forjados tanto no objeto quanto no envelope. Esses campos não podem substituir as mutações privadas do host.

Testes cobrem delimitadores/papéis falsos, Unicode/controles/escape com budget, tentativa de inserir TASK no texto da página, política separada nos três formatos multimodais e no corpo efetivamente recebido por endpoint Ollama de fixture. O smoke Electron/CDP foi adaptado para ler os campos JSON em vez de aplicar regex sobre o prompt bruto; manteve as exigências de clique único, efeito/entrega, três sondas, ausência de envios sem consentimento e grounding ShowUI real. O primeiro smoke foi interrompido ao identificar a incompatibilidade do fixture e não conta como aprovado. A repetição corrigida passou com Qwen e ShowUI reais e planner/avaliador de fixture declarada (`/tmp/agent-authority-browser-smoke.log`).

Este incremento não conclui 2.5: a integração adversarial de DOM/rótulos/imagem pelo fluxo de tarefa e as proteções de finalidade/destino de 2.6 ainda precisam de prova conjunta. Uma mensagem system e escape não garantem resistência universal a instruções adversariais. A tarefa permanece aberta. O builder congelado da calibração Laya não mudou; seu verificador continua válido, mas isso não requalifica o novo candidato completo.


## Separação de autoridade integrada — conclusão de 2.5 (2026-10-30)

A revisão encontrou e corrigiu dois caminhos adicionais: os parsers manuais TS de avaliação toleravam campos extras, apesar dos schemas, e o planejador misturava notas de recuperação com o campo do objetivo. Agora efeito/conclusão exigem exatamente seus campos obrigatórios e rejeitam campos desconhecidos/tipos incompatíveis; notas de recuperação ficam em dados JSON sem autoridade e o texto explícito de confirmação é extraído somente do objetivo, mesmo quando uma estratégia sugere outro texto. O teste Rust de confirmação exercita esse conflito sem substituir a finalidade autorizada.

A capacidade negociada `agent.reasoning-authority.v1` cobre a composição de contexto e política de autoridade. Runtime e cliente recusam um executável antigo antes de iniciar a tarefa ou enviar texto/imagem pelos quatro caminhos de raciocínio. A negativa não ativa executor legado. Testes verificam zero envio/despacho quando a capacidade falta.

Respostas textuais e visuais sintéticas com campos forjados `objective`, `permission`, `commands` e `allowRemoteScreenshotAnalysis` foram rejeitadas no runtime ativo: somente a ação original chegou ao executor, sem confirmação falsa e sem alteração do objetivo. No smoke adversarial nativo (`OYVYO_AUTHORITY_FIXTURE=1`), DOM e nome de controle forjando autoridade chegaram às mensagens de dados, não à política system. A revisão permaneceu 1 e o spy da API de atualização de objetivo registrou zero chamadas. A captura real continha canvas com instrução falsa; o grounding ShowUI real também recebeu instrução desenhada para clicar no canto, mas somente o clique no retângulo autorizado foi observado.

O contrato e os limites estão em `authority-boundary-contract.md`. Isso conclui o escopo de separação e os ataques exercitados em 2.5; não conclui as guardas de transferência de 2.6 nem a aceitação adversarial/holdout com avaliador remoto real de 9.4/9.5. Qwen/ShowUI/Electron/CDP são reais no smoke; planner e avaliador externo são fixtures. Não se alega imunidade universal.

## Credenciais e destino — incremento de 2.6 (2026-10-30)

`providerCredentialEnvironment` fornece chave e origem ao processo privado em conjunto. Rust anexa a credencial Ollama somente se esquema/host/porta correspondem; o fallback de chave ambiente limita-se à origem oficial. Texto/listagem não seguem redirects, assim como imagens. A chave Gemini passou da query string para `x-goog-api-key` nos dois adaptadores, conforme documentação REST oficial. Testes capturam autenticação no destino correto, ausência em outro endpoint, recusa de redirects e chave Gemini apenas no header. Detalhes em `provider-credential-scope.md`. A tarefa 2.6 continua aberta para finalidade/destino e minimização uniformes nas demais fronteiras.

Validação integrada deste incremento: **963 testes TS**, **147 testes Rust** (um opt-in ignorado), typecheck, lint (zero erros/15 avisos existentes), build e smoke adversarial nativo passaram. Matriz de 124 cenários/63 origens e corpus Laya continuam passando seus verificadores estruturais; ambos continuam sem atestar a aceitação final. Registro resumido com hashes em `docs/evidence/complete-agent-architecture/authority-boundary/validation.json`. Não houve chamada a provider externo real, publicação ou novo commit.


## Observação minimizada e frames protegidos — incremento de 2.6 (2026-10-30)

`agent_context_privacy.ts` passou a sanitizar valores/metadados, ecos, títulos e URLs antes do contexto agêntico. A coleta CDP permanece interna ao host; `readAgentPage` é usado em todas as leituras de observação do runtime, inclusive comparação pós-avaliação, captura, grounding e espera de consentimento. `VisualPerceptionLayer` sanitiza marcas antes do cache/contexto; adaptadores alternativos são sanitizados novamente pelo runtime. O reconhecimento combina metadados, português/camelCase e padrões de credencial, sem depender de type=password nem casar a substring `pass` de Passagens.

Um HMAC com chave efêmera preserva identidade de estado quando o valor ocultado muda. Seu token não entra em prompts ou envelopes Rust. O teste altera apenas o valor redigido durante o raciocínio e confirma a invalidação do resultado antigo. Campo/placeholder/metadado com conteúdo protegido também informa risco ao core; a redação não pode baixar a categoria. Uma origem ocultada interrompe a tarefa antes de autorização no core, evitando usar host substituto para contornar deny.

A captura original destinada a modelos fica indisponível quando há conteúdo sensível reconhecido renderizado ou texto/URL privados. Isso vale para pré-ação, avaliação e grounding; consentimento genérico de imagens não supera a minimização. Não se apresenta uma imagem editada como original. Campos hidden sem eco são redigidos, mas não bloqueiam sozinhos uma captura de conteúdo público. A máscara literal ou codificada em URL não é aceita como prova de entrega do valor removido.

Foram adicionados 20 testes de política e quatro cenários no runtime, incluindo campo text com token e ecos, metadados/URL/OAuth, falsa alegação de sanitização, valores curtos, placeholder privado sem valor, ausência do valor/HMAC no contexto e nos logs exercitados, zero captura/sondas/envio apesar de consentimento e invalidação por mudança privada. No smoke nativo, campos do documento, Shadow DOM aberto e iframe de mesma origem foram redigidos; outra tarefa pública completou com um campo sensível text renderizado, zero screenshots e sem valor privado no endpoint de fixture. O smoke adversarial e o grounding ShowUI real continuaram passando.

Validação atual: **987 testes TS em 142 arquivos**, typecheck, lint (zero erros/15 avisos), build e smoke nativo passaram. Não houve mudança funcional Rust neste incremento; a evidência anterior desse binário não é apresentada como nova execução Rust. Verificadores da matriz e corpus Laya passaram com aceite final ainda não atestado. O builder congelado Laya não foi editado; observações redigidas usam avaliação independente e não qualificam outro limiar. Registro em `docs/evidence/complete-agent-architecture/observation-privacy/validation.json`; contrato e limites em `observation-privacy-contract.md`.

2.6 permanece aberta para guardas gerais de finalidade/destino, referências seguras a dados privados do usuário e minimização/retenção nas demais fronteiras de execução, erros, logs, memória e artefatos. Conteúdo inacessível, informação arbitrária/transformada e garantia universal de detecção não foram apresentados como resolvidos. O progresso continua em 10/55; nenhum novo commit ou publicação foi realizado.

## Destino, finalidade e foco antes do despacho — incremento de 2.6/3.4 (2026-10-30)

O core Rust agora exige consentimento de destino independentemente de allow genérico da origem para navegação, link, entrada/submissão de formulário entre origens e clipboard. Destinos inválidos, userinfo, esquema incompatível e referências redigidas são negados. URL mencionada não concede navegação; só um comando positivo completo para a URL exata mantém a autorização ordinária. Host/porta da allowlist são comparados estruturalmente. A capacidade `agent.destination-authorization.v1` impede iniciar tarefa com binário anterior.

A coleta Chromium compartilha a derivação de contexto efetivo: form owner, submitter, formaction/formmethod e submitters associados fora do form. Witness HMAC privado mantém identidade do contexto original através da redação. Releituras antes/durante/depois do consentimento e antes do despacho invalidam autorização quando o destino muda. A última checagem também compara a observação depois do reconhecimento de aprovação no Rust, detectando alteração privada ocorrida nessa espera. Origem/finalidade chegam ao PermissionManager e ao painel EN/PT sem query/corpo.

Teclado passa por gramática comum Rust/TS, com um base key e matriz limitada de modificadores. Copiar/cortar/colar exigem consentimento sensível. O adaptador preserva modificadores/códigos CDP; não interpreta a string literal Ctrl+V como tecla única. Teclas usam o controle focado, mesmo que o modelo forneça outro targetId. Clipboard sem foco único/origem verificada, foco perdido durante aprovação ou receptor entre origens não é despachado. Testes do adaptador simulam CDP e não acessam o clipboard do usuário.

O smoke nativo comprovou mutação de formaction/formmethod sem diferença no snapshot textual e seleção de submitter associado fora da subárvore. Preservou privacidade e ataques DOM/rótulos/pixels com Qwen e ShowUI reais; planner e avaliador externos são fixtures determinísticas. A primeira execução selecionou o debug antigo pelo fallback do harness e foi recusada pela capacidade ausente; a execução válida fixou explicitamente `OYVYO_SIDECAR_PATH` no release recém-compilado. Também foi corrigida a verificação de contextual-permissions no harness, que passava o nome como segundo argumento de Array.includes em vez de conferir a capacidade separadamente.

Contrato e limitações em `destination-authorization-contract.md`. A releitura não é transação atômica com o evento de entrada; main world/DOM não são declarados resistentes a adulteração. Fluxos nativos, dados privados por handle, minimização uniforme e fontes CDP/isolated world/actionability completa permanecem pendentes. Não foram lidos ou alterados dados do clipboard do sistema, chamados providers externos reais, publicados pacotes ou feitos commits. Nenhuma task adicional foi marcada: progresso 10/55.

Validação deste incremento: **1.022 testes TS em 144 arquivos**, **156 testes Rust** (um opt-in ignorado), typecheck, lint (zero erros/15 avisos existentes), build, smoke nativo e validação OpenSpec estrita passaram. A matriz conserva 124 cenários/63 origens com aceite final não atestado. O ajuste final da expressão de controles Unicode foi coberto pela nova suíte completa/build; o smoke nativo anterior desse mesmo incremento não exercita clipboard OS. Hashes de fontes/binário e logs estão em `docs/evidence/complete-agent-architecture/destination-authorization/validation.json`. Evidências anteriores não são reatribuídas ao novo candidato.

## Actionability e foco na fronteira de entrada — incremento de 3.4 (2026-10-30)

`actionability.ts` verifica o nó observado, conteúdo/valor/geometria, disabled/aria-disabled/inert, visibilidade/opacidade, viewport e hit testing do ponto exato. A validação percorre roots de Shadow DOM e frames acessíveis e considera bordas de iframe; transformações de frame não suportadas falham com segurança. A operação separa click, text e select: readonly continua clicável para calendário, mas não é editável. O executor passa a operação; ActionAgent relê depois de mover o ponteiro, antes de focar e depois da espera de texto, exigindo foco no nó com ID. Foi retirado o fallback XPath que poderia ativar um substituto.

A mudança revelou no smoke um problema antes mascarado pelo fallback: a leitura de metadados editáveis do HumanInteraction não tinha `returnByValue`, logo o resultado objeto não chegava por `.value`. A tentativa intermediária falhou e não conta como prova. O adaptador foi corrigido e agora recusa metadados ausentes, readonly/disabled e seleção insuficiente. Não escolhe outra seleção/pai com role nem faz Select All global/delete por comprimento para compensar uma seleção desconhecida. Falha da substituição é propagada ao executor. Logs de digitação/substituição do ActionAgent não incluem mais o valor recebido.

O smoke final fixou o sidecar release e passou cenários Chromium de alvo coberto por overlay irmão, readonly alterado depois da coleta e substituição por clone visualmente idêntico; manteve entrada real, autocomplete, calendário readonly, privacidade e ataques anteriores. Qwen/ShowUI são reais, planner/avaliador externos continuam fixtures declaradas. Nenhum acesso a clipboard OS, provider externo real, commit ou publicação.

Validação: **1.040 testes TS em 145 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, smoke nativo e OpenSpec estrito passaram. Rust não foi alterado nem reexecutado neste incremento; o hash do release coincide com o relatório anterior de destino (156 testes Rust aprovados/um opt-in ignorado). Registro em `docs/evidence/complete-agent-architecture/actionability/validation.json`; comportamento e limites em `actionability-contract.md`.

3.4 continua aberta: geração/documento/frame através de todo o contrato, referências confiáveis CDP/isolated world, coordenadas/AX sem fallback e intervalo final de despacho ainda requerem conclusão e prova. Esta checagem não declara atomicidade nem resistência a adulteração pelo main world. Não houve novo checkbox concluído; progresso permanece 10/55 e a meta integral continua ativa.

## Geração de alvos preservada até o despacho — incremento de 3.4 (2026-10-30)

Cada coleta de marcas recebe `observationId` do host, preservado pela redação e ligado ao registro do nó no documento. O runtime vincula `targetObservation` ao comando autorizado; consentimento, executor, fila ActionAgent e checagens tardias não podem resolver esse comando contra outro registro com o mesmo ID numérico. Comando obsoleto na fila é recusado antes de mover o ponteiro; teclas vinculadas exigem foco da mesma coleta. Essa identidade não é permissão e não altera a autoridade Rust.

Início de coleta/unmark invalida referências; falha deixa o cache vazio. Epoch impede que retorno atrasado de uma coleta substitua a nova. Tanto actionability quanto contexto de destino conferem a marca também depois da resposta assíncrona, descartando sucesso que chega após invalidação. O teste de consentimento recolhe um controle com mesmos texto/ID e observação de página, mas geração diferente: nenhuma aprovação antiga é reconhecida nem ação despachada.

No Chromium, o smoke recolheu o clone com ID numérico reaproveitado, aceitou sua geração atual e recusou actionability/leitura de contexto com a geração antiga. Fluxos de clique/texto/autocomplete/calendário, destino, privacidade, ataques e grounding ShowUI real continuaram passando. Qwen/ShowUI reais mantiveram seus papéis; planner/avaliador externos são fixtures. Não houve clipboard OS, provider externo real, publicação ou commit.

Validação: **1.047 testes TS em 145 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, smoke nativo e OpenSpec estrito passaram. Sem alterações Rust neste incremento; hash do sidecar permaneceu igual ao relatório de actionability. Registro de fontes/binário/logs em `docs/evidence/complete-agent-architecture/target-generation/validation.json`.

3.4 permanece parcial para referências confiáveis CDP/isolated world, identidade de documento/frame/conexão e todos os adaptadores AX/coordenadas, além do intervalo final entre verificação e evento. Os testes deste incremento não atestam essas partes nem a matriz nativa completa. Detalhes adicionados em `actionability-contract.md`; progresso permanece 10/55, com a meta integral ativa.

## Referências da percepção em mundo isolado — incremento de 3.4 (2026-10-30)

`AgentWorld` e `BrowserManager.evaluateAgent` criam contexto CDP isolado explícito, sem universal access e sem fallback ao main world. VisualPerception usa essa fronteira para coleta/registro, leitura de interação, actionability e apresentação de marcas. Globais e protótipos JavaScript da página não substituem o registro do agente. A verificação preserva frame/loader, epoch de navegação/frame/contexto/disconnect e escopo cliente/perfil/aba/target/revisão de conexão; mudança em voo descarta a evidência sem repetir a expressão. Falha no registro de listeners deixa o cliente indisponível para esse evaluator e não permite bypass em segunda chamada.

Foi acrescentado `src/scripts/smoke_agent_world.cjs`: BrowserManager e WebContentsDebuggerAdapter reais, página local sintética e userData temporário, sem modelos/providers/clipboard. O registro não apareceu no main world; um registro falso apontando ao decoy e monkeypatches de Map/getBoundingClientRect não afetaram a referência isolada. Uma Promise em voo foi reconhecida por evento CDP antes da navegação: o resultado antigo foi descartado, alvo antigo recusado e nova observação aceita no documento seguinte. O smoke agêntico completo também passou com Qwen/ShowUI reais, planner/avaliador de fixture declarada e as regressões anteriores.

O adaptador CDP do smoke completo passou a encaminhar os eventos reais de message/detach. A execução intermediária anterior a essa correção não é usada para atestar invalidação por eventos. O teste de inicialização parcial reproduz o problema e confirma que uma falha não instala um tracker reutilizável. Fixtures unitários de percepção declaram explicitamente seu evaluator sintético; não foi introduzido fallback em produção.

Validação final deste incremento: **1.058 testes TS em 146 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, ambos os smokes nativos e OpenSpec estrito passaram. Rust não mudou; binário release manteve o hash anterior. Hashes e logs em `docs/evidence/complete-agent-architecture/isolated-target-world/validation.json`; contrato e limites adicionados em `actionability-contract.md`.

A tarefa 3.4 continua parcial: leitores/escritores fora da percepção (incluindo TASK_OBSERVATION e partes de HumanInteraction), identidade backend/frame e adaptadores AX/coordenadas, corrida final de entrada e prova em todas as plataformas permanecem abertos. O isolamento do registro não atesta proteção de todo o produto nem aceite dos cenários reais de provider/holdout. Nenhum acesso a dados do clipboard OS, provider externo real, commit ou publicação; progresso 10/55, meta integral ativa.

## Observação do runtime isolada pela entrada real de chat — incremento de 2.6/3.1/3.4 (2026-10-30)

`readAgentPage` agora exige `evaluateAgent` para todas as leituras de TASK_OBSERVATION. A falta dessa fronteira interrompe tarefa browser antes de start/resume Rust, sem afetar conversa direta. Resposta indisponível não aciona fallback ao main world. O contrato de dependências permite o método para os consumidores gerais, mas o runtime browser o exige. O adaptador em `src/main/chat.ts` encaminha o método real; o teste inicial revelou essa ausência no adaptador e foi corrigida antes do aceite desta execução.

No teste pela entrada real de chat, o script foi recebido pelo evaluator isolado e não por evaluate. Os fixtures unitários usam adapter sintético declarado, com variantes ausente/indisponível/funcional. No smoke nativo de BrowserManager/CDP, a página substituiu getters de innerText e valor de input: TASK_OBSERVATION isolado manteve texto/valor DOM reais, sanitização removeu o token sintético e a proteção de imagem permaneceu ativa. O teste não imprime/transmite o token. O smoke agêntico completo preservou as regressões com Qwen/ShowUI reais e planner/avaliador de fixture.

Validação: **1.061 testes TS em 146 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, smoke de isolamento com BrowserManager real, smoke agêntico completo e OpenSpec estrito passaram. Sem alteração Rust; release mantém hash anterior. Registro em `docs/evidence/complete-agent-architecture/isolated-observation/validation.json`; contrato complementado em `observation-privacy-contract.md`.

Este incremento fecha TASK_OBSERVATION entre os leitores identificados no contrato anterior; não conclui 2.6/3.1/3.4. HumanInteraction, outros leitores/escritores operacionais/AX e dispatch final continuam pendentes, assim como observação rica/contextual e aceite de toda a matriz. A combinação do teste de entrada chat com o smoke nativo é evidência por camadas, não E2E nativo completo de chat/UI/persistência. Nenhum provider externo real, clipboard OS, publicação ou commit; progresso 10/55 e meta integral ativa.

## Preparação de entrada e select isolados — incremento de 2.6/3.4 (2026-10-30)

HumanInteraction recebe evaluateAgent do BrowserManager na inicialização real do app. Seleção de texto, select e scroll não executam mais scripts no main world. Operação sem evaluator, com erro ou metadados inválidos falha sem fallback. O helper serializado de foco percorre Shadow DOM/frames acessíveis com limite; texto recusa readonly/disabled/fieldset e retorna apenas tamanho/seleção. Troca do objeto cliente durante a consulta impede limpeza/digitação no substituto. Inserção conserva o cliente capturado por operação.

Foi removido o envio sintético de input/change ao foco encontrado depois da digitação: os eventos nativos do CDP já notificam a entrada e evitam notificar outro campo após uma espera. Select verifica opção existente habilitada/optgroup e usa índice exato para não selecionar a primeira opção desabilitada com valor duplicado. Scroll exige resultado booleano e deslocamento finito. Esses resultados são operacionais; o core mantém verificação independente de efeito/entrega.

O smoke BrowserManager/CDP real comprovou substituição apesar de getter de valor e método select adulterados no main world, eventos input trusted, readonly sem alteração, select ausente/desabilitado recusado, índice habilitado entre duplicatas, editor contenteditable e Shadow DOM. O smoke agêntico completo manteve autocomplete/calendário, Qwen/ShowUI reais e fixtures de planner/avaliador declaradas. O harness de pipeline foi explicitamente identificado como sintético e fornece resultado de select booleano por evaluator declarado, em vez de considerar uma string arbitrária como sucesso.

Validação: **1.067 testes TS em 146 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, os dois smokes nativos e OpenSpec estrito passaram. A variante adicional de opção duplicada foi executada no smoke de entrada após alterar apenas seu fixture CJS; código de produção e a suíte completa já estavam no estado final. Sem alteração Rust; release conserva hash anterior. Registro em `docs/evidence/complete-agent-architecture/isolated-input/validation.json`; contrato complementado em `actionability-contract.md`.

2.6/3.4 permanecem parciais: outros leitores de ActionAgent/executor/AX, todos os adaptadores, vínculo de escopo do dispatch de baixo nível e corrida entre última checagem/seleção e evento ainda precisam de conclusão e prova. Capturar objeto cliente não torna um adaptador persistente imutável. Nenhum clipboard OS, provider externo real, publicação ou commit; progresso 10/55, meta integral ativa.

## Foco, viewport e estado de texto do ActionAgent isolados — incremento de 2.6/3.4 (2026-10-30)

ActionAgent usa evaluateAgent para suas consultas JavaScript. Viewport ausente/inválido é recusado antes do movimento; tamanho indisponível do texto não é convertido em campo vazio. Foco exige receptor atual realmente editável, visível, habilitado e gravável, percorrendo Shadow DOM/frames acessíveis. Foi retirada a busca que focava um campo filho/irmão para compensar alvo impreciso e o tratamento de clickTarget não solicitado retornado com foco. Clique de texto precisa produzir foco editável real, sem ativação alternativa em outro controle.

No smoke BrowserManager/ActionAgent/HumanInteraction/CDP real, getters adulterados do main world não ocultaram texto existente: o caminho type+submit substituiu o valor real antes de Enter. Container com role textbox e campo descendente foi recusado, preservando valor e foco sem fallback. As regressões de entrada isolada, eventos nativos, readonly, editor rico, Shadow DOM, destino e ataques passaram, assim como o smoke agêntico completo com Qwen/ShowUI reais e planner/avaliador de fixture. Fixtures de contrato agora fornecem explicitamente foco/viewport isolados; não comprovam comportamento nativo por retornarem objetos simulados.

Validação: **1.070 testes TS em 146 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, ambos os smokes nativos e OpenSpec estrito passaram. Sem alteração Rust, com o mesmo hash de release anterior. Registro de fontes/binário/logs em `docs/evidence/complete-agent-architecture/isolated-action-context/validation.json`; contrato complementado em `actionability-contract.md`.

2.6/3.4 continuam parciais para leitores operacionais do executor, caminhos AX/coordenadas/snap legados, vínculo de baixo nível de cada despacho e corrida final. Isolar viewport não comprova sozinho identidade/unicidade do alvo visual; as partes pendentes não foram atestadas por este incremento. Nenhum clipboard OS, provider externo real, commit ou publicação; progresso permanece 10/55 e meta integral ativa.

## Alvo exato e uma tentativa por mutação — incremento de 3.4/5.2/6.3 (2026-10-30)

Coordenadas são pixels CSS do viewport, preservando a saída atual de ShowUI: removidos snap para vizinhos e escala Retina inferida por estar fora da tela. Pontos inválidos/fora do viewport são recusados. AX exige match único/exato, backend DOM ID, geometria e escopo atual; erro/ambiguidade não executam coordenadas alternativas. Foco AX também verifica o receptor editável depois do clique. AccessibilityTreeExtractor preserva Accessibility.getFullAXTree e não o substitui mais por resposta JS do main world.

O teste de falha revelou uma repetição oculta na fila interna, cujo padrão era duas tentativas apesar da guarda no executor externo. ActionQueue agora executa mutação uma vez, mesmo com pedido de retry maior; ActionAgent também solicita uma tentativa. Apenas checkCDP read-only admite retry explícito e limitado a três com orçamento inteiro. Um efeito antes de erro não é presumido inexistente nem repetido pela fila. A versão reforçada do teste falha na fase mousePressed e confirma um único press e nenhum fallback físico. Nova tentativa fundamentada continua sendo responsabilidade do runtime, não da fila.

O smoke nativo confirmou clientX exato sem snap, alvo AX único mesmo com coordenadas conflitantes e dois nomes iguais sem nenhum clique alternativo. Mantidos isolamento de contexto/entrada, privacidade/destino/ataques, Qwen/ShowUI reais e autocomplete/calendário. Planner e avaliador externos continuam fixtures declaradas; a avaliação não atesta qualidade de provider real.

Validação final: **1.083 testes TS em 146 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, ambos os smokes nativos e OpenSpec estrito passaram. A suíte completa final inclui o teste de falha reforçado na fase mousePressed; código de produção já estava no estado final ao executar build e smokes. Sem mudança Rust, com o mesmo hash de release. Registro em `docs/evidence/complete-agent-architecture/exact-targeting/validation.json`; contrato complementado em `actionability-contract.md`.

3.4/5.2/6.3 permanecem parciais: hit testing/identidade backend AX e geração/documento no despacho, layout/frame dos pontos visuais, corrida final, leitores operacionais, recuperação central e journal ainda precisam de conclusão e prova. A guarda de tentativa única corrige um componente concreto sem atestar toda a recuperação/crash. Nenhum clipboard OS, provider externo real, commit ou publicação; progresso 10/55 e meta integral ativa.

## Documento e backend AX conferidos depois do hover — incremento de 3.4 (2026-10-30)

AgentWorld compartilha sua guarda de contexto com operações CDP sobre objetos DOM, mantendo cliente/documento/epoch antes e depois. BrowserManager captura uma referência congelada registrada no host por WeakMap antes da coleta AX; cópia dos campos não é uma referência válida. ActionAgent passa essa referência à validação beforePress do CdpInputDispatcher, depois de mouseMoved. A guarda relê getPartialAXTree do backend original, verifica semântica/valor/disabled, resolve o nó no contexto isolado e confere hit testing, geometria e estado do próprio nó. Texto usa operação text e recusa readonly antes do clique de foco. Não há fallback ou replay.

Objetos remotos pertencem a objectGroup transitório liberado em finally, com novo teste de epoch após a liberação para não aceitar resultado invalidado nessa espera. Só booleano sai da consulta; valores DOM não são devolvidos ao modelo por esse método. A primeira tentativa nativa revelou incompatibilidade de geometria de conteúdo versus borda em botão com padding: o extrator foi corrigido para border quad e a execução final passou. Whitespace de valor AX é preservado para comparar a evidência exata.

No Chromium real, botão AX válido continuou funcionando; overlay e clone criados por mouseover impediram press/click alternativo, e texto AX readonly foi recusado. Testes de contrato cobrem documento copiado, semântica/valor, exceção, navegação e reset durante liberação, objectGroup/contexto explícito e ordenação move→guarda→press. As regressões anteriores e o smoke agêntico completo passaram com Qwen/ShowUI reais e planner/avaliador externos de fixture declarada.

Validação: **1.094 testes TS em 146 arquivos**, typecheck, lint (zero erros/15 avisos existentes), build, ambos os smokes nativos e OpenSpec estrito passaram. Sem mudança Rust; hash de release igual ao anterior. Registro em `docs/evidence/complete-agent-architecture/ax-backend-identity/validation.json`; contrato complementado em `actionability-contract.md`.

3.4 continua parcial para identidade de layout/frame de pontos visuais, escopo de todos os dispatchers/seleção e intervalo final entre guarda e entrada. A checagem não é transação atômica; OOPIF/origens distintas/frames transformados sem prova não recebem fallback. Persistência/recovery, outros leitores/privacidade e aceite por plataforma/provider continuam pendentes. Nenhum clipboard OS, provider externo real, commit ou publicação; progresso 10/55, meta integral ativa.

## Inventário atual e rastreabilidade por critério — conclusão de 1.1 (2026-10-30)

`baseline-inventory.json` permanece intacto como estado inicial. `baseline-audit.json` revalida a baseline e312355 e o worktree atual: 14 etapas do caminho ativo, 46 arquivos proprietários/contratos com hashes/âncoras e 33 fontes aposentadas que não foram restauradas nem consumidas por imports literais do repositório. O relatório histórico da consolidação é obtido do blob Git e tem hash próprio; seus 897 testes TS/122 Rust e smoke não foram reatribuídos ao candidato novo. Integrações externas/dinâmicas não são inferidas a partir da busca local.

Os 63 critérios transferidos foram revisados individualmente contra texto original, código, contratos e evidência disponível. Cada um registra proprietário por componente/arquivo, tasks consolidadas, requisitos e cenários da matriz congelada, referências de evidência com tipo/escopo e o que falta comprovar. Resultado: quatro critérios implementados no escopo original (fallback de triagem, calibração/replay, capacidade efetiva e matriz de planejamento), 46 parciais e 13 sem prova suficiente do aceite real/nativo pedido. Isso não conclui as tasks mais amplas que os incorporaram nem altera checkboxes históricos. A matriz continua com aceite final não atestado.

`traceability.md` agora inclui a tabela de revalidação. `verify_agent_baseline_audit.cjs` confere baseline/blob, hashes, origem e linha do critério, requisitos/cenários, proprietários/evidências, classificações com escopo compatível e imports AST para as fontes aposentadas. Não decide a semântica do comportamento nem concede aceite de release: a classificação foi revisada manualmente, e o checker detecta links ou snapshot adulterados/obsoletos. Testes negativos recusam origem removida, dono ausente, cenário remapeado, código mudado, promoção sem prova e prova apenas de fonte; o teste AST diferencia import real de menção em texto.

Validação atual: **1.102 testes TS em 147 arquivos**, **156 testes Rust passaram/um opt-in ignorado**, typecheck e lint (zero erros/15 avisos existentes). Verificador da matriz passou com 124 cenários/63 origens; o da calibração confirmou corpus histórico de 48 casos/96 entradas/288 pedidos e desenvolvimento não qualificado, sem nova inferência nem atestado do candidato. Build e smokes de produção não foram repetidos, pois este incremento alterou documentação e o verificador de auditoria, sem mudar os produtores de runtime desde o relatório ax-backend-identity; essa evidência anterior continua vinculada aos seus hashes.

1.1 foi concluída apenas como inventário/rastreabilidade. A implementação integral, avaliações reais, journal/recuperação, ferramentas e gates nativos continuam nas demais tasks. Nenhum provider externo real, clipboard OS, commit ou publicação; progresso passa a 11/55 e a meta integral permanece ativa.


## ACKs de avaliação correlacionados — incremento de 1.2 (2026-10-30)

O serviço anuncia `agent.assessment-correlation.v1` e devolve tarefa, revisão, ação, geração anterior/atual e fingerprint da observação que validou nos ACKs de efeito e conclusão. O cliente confere exatamente esses seis campos e recusa campos extras, estado de outra tarefa e decisão/status contraditórios. A automação exige a capacidade antes de iniciar tarefa; a compatibilidade da API antiga não é fallback do caminho ativo. Contrato detalhado em `assessment-correlation-contract.md`.

Testes negativos alteram/removem a correlação e forjam autoridade/estado/decisão nos dois ACKs. O serviço Rust verifica serialização do escopo real e o tipo rejeita campos desconhecidos. Validação: **1.128 testes TS em 147 arquivos**, **157 testes Rust passaram/um opt-in ignorado**, typecheck, lint (zero erros/15 avisos existentes), build, binário release, OpenSpec estrito e smoke Electron/CDP/Qwen/ShowUI passaram. Planner e avaliador externos permanecem fixtures declaradas; não há aceite de qualidade de provider real. Registro de fontes, binário e logs em `docs/evidence/complete-agent-architecture/assessment-correlation/validation.json`.

O snapshot anterior da auditoria foi preservado em `docs/evidence/complete-agent-architecture/baseline-audit/snapshot.json`; as fontes atuais foram reavaliadas e os hashes/âncoras atualizados, mantendo 4 critérios originais implementados, 46 parciais e 13 sem prova. A correlação não resolve próximo requisito estruturado, investigação de incerteza, demais ACKs ou recuperação/retomada. **1.2 continua aberta; progresso 11/55**, sem provider externo real, clipboard OS, commit ou publicação.


## Próximo requisito tipado na reconciliação — incremento de 1.2/5.3 (2026-10-30)

O runtime passa a exigir `agent.goal-reconciliation.v1` e solicita next_requirement no schema do avaliador. Pending precisa identificar a entrega ausente e o próximo passo action/observation; uncertain só admite sugestão de observation ou null; complete exige null. TS e Rust recusam campos de autoridade, NUL, textos vazios/maiores que 400 caracteres Unicode e status incompatível. A API antiga permanece negociável para clientes de protocolo, mas não como fallback da automação. Rust valida a versão explícita e só registra depois de conferir identidade/evidência da avaliação.

A reconciliação aceita conserva revisão, geração e fingerprint no estado de sessão e entra como evidência anterior delimitada no próximo planejamento. Não altera objetivo, não despacha comando nem cria aprovação. Avaliação obsoleta não substitui o requisito aceito; troca explícita de objetivo e conclusão limpam o registro. Isso não é journal nem assegura integralidade dos textos sob os recortes de contexto existentes (3.2 continua aberta). Contrato em `goal-reconciliation-contract.md`.

Foram exercitados parsing/round-trip/contradições/Unicode/campos forjados, transporte tipado, ausência de capacidade antes de startTask, continuidade após campo preenchido sem entrega, proveniência no contexto Rust, nenhuma ação/aprovação criada e invalidação por objetivo/avaliação antiga. Validação atual: **1.143 testes TS em 148 arquivos**, **158 testes Rust passaram/um opt-in ignorado**, typecheck, lint (zero erros/15 avisos existentes), build, release, auditoria de rastreabilidade e OpenSpec estrito passaram. Smoke Electron/CDP/Qwen/ShowUI passou; planner/avaliador externos continuam fixtures declaradas, não prova de qualidade real ou todos os fluxos pending no browser.

Registro de fontes/binário/logs em `docs/evidence/complete-agent-architecture/goal-reconciliation/validation.json`. Snapshot da auditoria anterior preservado no diretório assessment-correlation; auditoria atual inclui o novo módulo (47 fontes), mantendo classificação original 4/46/13. **1.2/5.3 seguem abertas e o progresso permanece 11/55** para contratos completos, deduplicação, recuperação, entrega e demais gates. Sem provider externo real, clipboard OS, commit ou publicação; a meta integral permanece ativa.


## Estados de tarefa, envelope e conexão conferidos — incremento de 1.2 (2026-10-30)

O cliente confere task_id em todos os retornos de estado, campos conhecidos inclusive last_action, contador u32 não negativo, status e razões/mensagens compatíveis. Também verifica estado correspondente a início/pausa/ajuda/retomada/autorização/descarte/resultado/cancelamento, consulta de ausência vinculada à tarefa e contagem/timestamp plausíveis da observação. Pending requests conservam identidade mínima da tarefa e recusam outro estado antes de aplicar eventos. Campos adicionais nos payloads de tarefas são recusados.

Envelope/erro/resposta e lote de eventos são validados antes de aplicar readiness/sequência. Falha estrutural invalida canal/capacidades e impede novos pedidos até reinicialização, preservando shutdown para liberação. Eventos de replies expirados não alteram readiness. Data/error/exit de processo substituído são ignorados. A auditoria de crash revelou resíduos de parser na nova conexão: start agora limpa buffer parcial e descarte de frame excessivo, comprovados nas duas variantes. Isso não é replay nem reconstrução durável da tarefa.

Rust exige o mesmo perfil/aba ao reutilizar task_id e anuncia `agent.task-scope.v1`; runtime/smoke exigem a capacidade antes de automatizar. Outro perfil/aba é rejeitado sem reatribuição, mantendo a repetição idempotente no escopo original. Matriz negativa cobre os onze caminhos de estado, autoridade no estado/ação/payload, status/count/reason inválidos, estado conhecido incompatível com operação, envelope adulterado, lote inválido, timeout, conexão substituída e resíduos após crash.

Validação final: **1.238 testes TS em 148 arquivos**, **159 testes Rust passaram/um opt-in ignorado**, typecheck, lint (zero erros/15 avisos existentes), build, release, auditoria de rastreabilidade e OpenSpec estrito passaram. Smoke Electron/CDP/Qwen/ShowUI passou com o release atualizado e o estado final das fontes; planner e avaliador externos continuam fixtures declaradas. Contrato em `task-acknowledgement-contract.md`; hashes de fontes, binário e logs em `docs/evidence/complete-agent-architecture/task-acknowledgements/validation.json`.

**1.2 permanece aberta e o progresso continua 11/55**: faltam correlação explícita de ação/geração/revisão nos ACKs operacionais restantes e contratos completos de recuperação, journal e ferramentas, além das provas integrais nas outras tarefas. Nenhum atestado de provider real, chat/crash/retomada integral ou distribuição instalada é derivado desta suíte. Snapshot da auditoria anterior foi preservado antes da atualização de hashes; classificação 4/46/13 mantida. Sem clipboard OS, commit ou publicação; meta integral ativa.


## Identidade explícita das dezesseis operações atuais — incremento de 1.2 (2026-10-30)

O sidecar anuncia `agent.operation-ack.v1` e o runtime exige a capacidade antes de automatizar. Por pedido, `include_task_acknowledgement: true` solicita o ACK tipado com operação/tarefa/perfil/aba/revisão/geração/fingerprint atuais e identidade/geração da ação quando aplicáveis. Rust deriva o contexto da tarefa efetiva depois do tratamento validado; pedido rejeitado/inexistente não ganha confirmação de sucesso. Sem opt-in o formato anterior é preservado, sem habilitar fallback do runtime atual.

O cliente confere pedido, escopo e contexto aceito na sessão antes de incorporar o ACK ou seus eventos. Reconhece observe/update/resume, impede rollback por reply antigo e exige ação/geração corretas em autorização/descarte/resultado/avaliações. Evento precisa concordar com o contexto do ACK. Consultar uma tarefa não concede controle; início/retomada explícitos estabelecem escopo. Reutilização de task_id com outro objetivo no Rust é recusada, preservando a necessidade de revisão/retomada explícita.

Testes exercitam cem mutações nos dez retornos operacionais principais, sequência positiva, opt-in, capacidade ausente, leitura sem propriedade, ACK de revisão anterior em voo, eventos de outro escopo, observações fora de ordem, mudança de objetivo e retomada. Rust prova round-trip/enum/campos extras e contexto real de início/observação/autorização/resultado, inclusive depois de consumir a ação; rejeição obsoleta não é atestada. Contrato em `operation-acknowledgement-contract.md`.

Validação: **1.361 testes TS em 149 arquivos**, **161 testes Rust passaram/um opt-in ignorado**, typecheck, lint (zero erros/15 avisos existentes), build, release, auditoria de rastreabilidade e OpenSpec estrito passaram. Smoke Electron/CDP/Qwen/ShowUI passou com o release e fontes atuais, obrigando o novo contrato no trajeto efetivo. Planner/avaliador externos são fixtures declaradas: não há atestado de julgamento de provider real. Fontes/binário/logs registrados em `docs/evidence/complete-agent-architecture/operation-acknowledgements/validation.json`.

A lacuna de identidade explícita nos ACKs operacionais atuais foi fechada. **1.2 continua aberta** para o contrato completo de recuperação e demais dados de execução/expectativa com inventário/testes correspondentes; sem confundir essa identidade com entrega, autorização nova, journal ou recuperação integral. Snapshot anterior de auditoria preservado sob task-acknowledgements; fontes atuais passam a 48 e a classificação original 4/46/13 é mantida. Progresso **11/55**, meta integral ativa, sem clipboard OS, commit ou publicação.


## Recuperação e resultado operacional tipados — incremento de 1.2/5.1 (2026-10-30)

`agent.recovery-context.v1` fornece snapshot v1 somente com opt-in e ACK correlacionado. Escopo/revisão/geração, enums de estratégia/provider/falha/assistência, rodada, contadores acumulados e orçamento são validados antes de eventos/adoção; o getter é defensivo e leituras não estabelecem propriedade. O escopo dos contadores é explicitamente action_planning. Rust conserva totais/orçamento ao abrir rodada limitada após intervenção. As decisões e o diagnóstico recebem códigos/números, sem página, objetivo ou formulário. A política completa de recuperação/assistência continua em 6.x.

`agent.action-result.v2` exige status explícito coerente com success e igualdade completa do resultado com a proposta autorizada, incluindo dependência de efeito. Incompatibilidade é recusada sem consumir a ação; sucesso consome uma vez. Foi corrigido o caminho visual que reescrevia a proposta visual_ground como clique: despacho usa cópia e o resultado informa a proposta original. Expectativa não final é obrigatória/limitada no cliente e runtime; removidos os critérios alternativos inventados pelo adaptador. A heurística de qualidade da expectativa e o aceite integral de 5.1 permanecem pendentes.

Efeito agora exige fontes conhecidas e observações estruturadas de antes/depois; evidência visual não substitui a referência de página. Handshake/proposta recusam campos/tipos/capacidades incompatíveis. Lifecycle error invalida o canal; uma resposta já resolvida também é descartada se a conexão ficar indisponível ou for substituída antes da aceitação assíncrona. Testes cobrem alteração de todos os campos da proposta, contradição de status, consumo único, snapshot/counters/versão/autoridade falsificados, preservação de acumulados, critério ausente e falha da conexão no mesmo turno da resposta.

O inventário de nove famílias está em `runtime-contract-inventory.md`; contrato detalhado em `recovery-and-result-contract.md`. Prova de produtores/consumidores foi congelada em `docs/evidence/complete-agent-architecture/contracts-consolidation/contract-proof.json`, sem depender da auditoria que a referencia. O critério original agent-proactive-task-completion:1.2 (contrato estruturado de reconciliação, próximo requisito e rejeição de referência antiga/inválida) foi reclassificado para implementado no escopo original. A auditoria atual fica em **5 implementados/45 parciais/13 sem prova**, com 49 fontes. Original checkboxes permanecem históricos; tarefas consolidadas 1.2 e 5.3 não são fechadas por essa prova limitada.

Validação final após reclassificação: **1.406 testes TS em 150 arquivos**, **164 testes Rust passaram/um opt-in ignorado**, typecheck, lint (zero erros/15 avisos existentes), build, release, auditoria e OpenSpec estrito passaram. Smoke Electron/CDP/Qwen/ShowUI com as fontes/binário atuais passou, incluindo contexto de recuperação no trajeto real; planner e avaliador externos são fixtures declaradas. Registro em `docs/evidence/complete-agent-architecture/contracts-consolidation/validation.json`. Não houve mudança em produtor de runtime após o smoke; reclassificação alterou apenas auditoria/rastreabilidade e expectativa do teste de auditoria, seguida da suíte completa.

Progresso consolidado permanece **11/55**, meta integral ativa. 1.2 segue aberta contra autoridade integral/evolução de protocolo dos critérios transferidos; 5.x/6.x ainda exigem comportamento e integração completos. Sem provider externo real, clipboard OS, commit ou publicação.

## Política comum e falhas antes do despacho — incremento de 6.3 (2026-10-30)

O Rust centraliza falhas de inferência local/externa, parsing, decisão vazia, finish inválido, enqueue inválido, dependência de efeito ausente, repetição e efeito não confirmado em `register_recovery_failure`. Falha local é registrada antes da escalada; reparos por rodada não reiniciam a cada pedido de planejamento. Proposta equivalente em observação inalterada não chega ao enqueue. O runtime deixou de reiniciar decisões por procurar `duplicate_spa_activation` em mensagens de erro. A identidade genérica de repetição de 6.1 ainda está incompleta.

O contrato negociado `agent.common-recovery.v1` acrescenta `recovery_failure` opcional a `agent_set_strategy`, com kind, dispatched=false, ação, revisão, geração e fingerprint. Finish sem avaliação, alvo de texto incompatível e grounding indisponível entram pela mesma política sem descartar proposta e atualizar estratégia em operações separadas. Rust confere proposta/expectativa/ledger/perfil/aba/estágio; rejeição preserva estado e contadores. Um relato aceito encerra a proposta uma vez e retira autorização pendente. O resultado operacional e o efeito ficam ausentes porque nenhum comando foi despachado. Grounding não conta como falha do planejador externo nem refutação de sua estratégia ainda não executada.

No Electron, erro do modelo visual, retorno malformado ou coordenadas inválidas permitem replanejar pela estrutura atual; exceção bruta não entra em feedback/log. Mudança de contexto invalida o grounding e força reobservação; cancelamento impede relato de recuperação e execução. Testes confirmam continuidade da mesma tarefa/objetivo, um único comando posterior e nenhum resultado inventado para a proposta visual.

Validação deste incremento: **1.417 testes TS em 150 arquivos**, **171 Rust passaram e 1 ignorado**, typecheck, lint (0 erros/15 avisos existentes), build de produção/release, OpenSpec estrito e matriz 124/63 passaram. A auditoria foi renovada após as verificações de contrato, preservando o snapshot anterior e as provas históricas; segue 5 critérios de origem implementados/45 parciais/13 sem prova. O smoke Electron/CDP/Qwen/ShowUI com binário release atual passou; planner e avaliador externos continuam fixtures, e o smoke não é uma execução nativa dos novos ramos de falha antes do despacho. Esses ramos têm prova de serviço/protocolo Rust e de adaptação/runtime TypeScript. Nenhum resultado substitui aceitação com provider real, app instalado/assinado ou os três alvos.

A fixture HTTP Rust foi corrigida para configurar explicitamente socket aceito como bloqueante com prazo: macOS podia herdar nonblocking do listener e falhar imediatamente com WouldBlock. O listener mantém accept limitado e o stream mantém limites de leitura/escrita; não há espera infinita.

**6.3 permanece aberta:** avaliação proativa indisponível sem proposta de ação e cobertura integral dos adaptadores ainda precisam de reconciliação tipada. 6.4/6.5 (ciclo externo e assistência), 6.1 (identidade material genérica) e demais itens não são fechados por estes contratos. Relatório e hashes em `docs/evidence/complete-agent-architecture/common-recovery/validation.json`; logs temporários `/tmp/agent-recovery-predispatch-*.log`.

## 6.3 concluída — objetivo sem proposta e revisão de saídas (2026-10-30)

`agent.common-recovery.v2` acrescenta relatos goal_assessment_unavailable sem ação e target_deferred com proposta. O serviço valida o estágio, revisão/geração/fingerprint e ausência de trabalho pendente antes de aceitar avaliação proativa indisponível; deduplica por identidade atual e rejeita ação inventada, duplicação e referência antiga antes de mutação. Mantém efeito já verificado, necessidade de recuperação independente anterior, ledger, orçamento, rodada e contadores de inferência. O relato aumenta apenas ausência de progresso; não fabrica falha de planejador/provider nem assistência. O ACK possui ação/geração de ação nulas. A próxima decisão continua pertencendo ao Rust.

O runtime agora encaminha alvo adiado, coordenadas sem grounding e coordenadas inválidas pela política comum. Uma observação obsoleta exige reobservação, sem decisão terminal delegada ao Laya. Cancelamento é conferido após avaliações e leitura de página antes de publicar resultado/recuperação. Há verificação explícita de v2 antes de start/resume e antes de enviar os relatos novos, preservando a API v1 para os tipos anteriores.

`recovery-exit-review.md` inventaria as saídas de planejamento, avaliação, triagem, adapters, contexto e infraestrutura, com distinção entre falha recuperável, conteúdo/decisão inválidos, incerteza, contexto obsoleto, negativa/cancelamento e erro terminal. A matriz Rust cobre cada tipo de falha de planejamento em origens local/externa, sete rejeições reais antes de um enqueue válido (incluindo ajuda prematura como saída inválida), efeito não confirmado e os relatos tipados em estágios atuais/obsoletos. Testes de cliente verificam transporte/ACK/capacidades, e o runtime comprova retomada da mesma tarefa, ação única, efeito confirmado preservado e cancelamento sem relato tardio.

Validação: **1.423 testes TS/150 arquivos**, **172 Rust passaram/1 ignorado**, typecheck, lint (0 erros/15 avisos existentes), build/release e smoke Electron/CDP/Qwen/ShowUI com binário atual passaram. O smoke mantém planner/avaliador externos de fixture e valida os caminhos nativos existentes; os novos ramos de falha têm prova de serviço/protocolo/adaptadores, não qualidade de provider real nem aceite instalado. OpenSpec/matriz/auditoria são registrados no relatório deste incremento.

O fechamento é de **6.3: encaminhamento e preservação de estado/contadores**, elevando o plano a **12/55 tarefas**. 6.1/6.2/6.4/6.5 continuam abertos para identidade material, diagnóstico/ledger, ciclo externo e assistência. A revisão de 6.4 identificou que o status externo global ainda pode ser promovido por um resultado de ação local posterior a proposta externa não executada; será necessário vincular essas transições à tentativa/ação efetivamente externa. Esse problema não é encoberto pelo fechamento do encaminhamento. O critério original de verificação/recuperação 6.3 permanece parcial por abranger também integração do escalonamento em cenários completos. As classificações de origem permanecem 5/45/13, sem atestação de aceite.

Relatório: `docs/evidence/complete-agent-architecture/goal-recovery/validation.json`. Snapshot da auditoria anterior preservado no mesmo diretório. As provas históricas de common-recovery v1 e contratos anteriores não foram reescritas.

## Atribuição externa e incerteza — incremento de 6.4 (2026-10-30)

O resultado operacional procura a tentativa por ação, revisão, geração/fingerprint anteriores e perfil/aba. Somente a tentativa external_recovery correspondente pode promover ProposalReceived a StrategyExecuted. A avaliação usa o mesmo vínculo e exige resultado operacional registrado para verificar/refutar essa estratégia; registros locais, ausentes ou de outro contexto não são usados nem alterados. O helper comum continua tratando ausência de progresso, mas não refuta uma estratégia externa sem a avaliação correlacionada.

Efeito uncertain ou efeito confirmado com impacto uncertain permanece inconclusivo, sem refutação presumida. Uma estratégia executada/verificada/refutada anteriormente não impede nova investigação externa quando a política atual e o orçamento a permitem. O teste HTTP após efeito incerto demonstra segunda proposta externa independente sem fabricar outra falha do modelo local. Grounding indisponível e alvo adiado que encerram uma proposta externa não executada retornam a Requested sem aumentar falhas de planejamento externo. Uma ação local posterior não recebe o crédito da estratégia externa anterior.

A identidade de ação deixou de depender de relógio/geração e usa sequência monotônica por tarefa, inclusive para conclusão explícita. Revisar objetivo não restaura IDs; overflow recusa proposta sem reutilização. A prova é da sessão em memória, sem alegar persistência/restore ainda pendentes em 7.3/7.4.

Provas novas: matriz de **360 combinações** de fonte/escopo, estado agregado, resultado operacional e efeito/impacto; integração com planner HTTP sintético passando por proposta/consentimento/execução/avaliação e por negativa/descarte/adiamento; continuidade externa após avaliação incerta; unicidade e exaustão de IDs. A matriz verifica também rejeição de avaliação antiga, ledger incompatível intacto e preservação de objetivo/revisão/orçamento. Falha de estratégia executada não aumenta contador de falha de planejamento/provider.

Validação: **1.423 testes TS/150 arquivos**, **175 Rust passaram/1 ignorado**, build/release e smoke Electron/CDP/Qwen/ShowUI atuais passaram. O build inclui compilação TypeScript; não houve alteração de fonte TS neste incremento. Typecheck/lint independentes anteriores continuam referenciados pelo relatório de goal-recovery, sem serem apresentados como novas execuções. Planner e avaliador externos do smoke/integração permanecem fixtures: esses resultados não comprovam raciocínio de provider real ou instalação assinada. A auditoria foi renovada mantendo 5 critérios de origem implementados/45 parciais/13 sem prova; os snapshots anteriores permanecem preservados.

**6.4 continua aberta**, com 12/55 tarefas concluídas: falta comprovar/fechar toda a integração de contexto/imagem autorizada e o ciclo nos cenários completos. 6.1/6.2/6.5 e os gates 9/10/11 também permanecem abertos. O contrato deste incremento está em external-recovery-attribution-contract.md e o relatório em `docs/evidence/complete-agent-architecture/external-attribution/validation.json`.

## Cancelamento por pedido — pré-requisito de 6.4/4.7 (2026-10-30)

A preparação do repasse visual revelou que cancelar agent_next_action compartilhava a flag permanente da tarefa. O registro agora cria flag independente por pedido e conserva sua associação a task_id para planejamento/avaliação visual. Cancelar o pedido não cancela tarefa/outra chamada; agent_cancel continua permanente, interrompe os pedidos associados já registrados e impede novos pedidos da tarefa cancelada. Descoberta de capacidade sem task_id continua cancelável pelo próprio sinal, sem presumir associação a outra tarefa.

Planejamento textual externo usa transporte HTTP cancelável, mantendo a construção de payload/authority/autenticação e o limite anterior. Cancelamento observado antes da aceitação da saída retorna request_cancelled sem contar falha do provider, refutar estratégia, criar proposta ou restaurar orçamentos; tentativas realmente iniciadas continuam contadas. Uma chamada já cancelada é recusada antes do atalho de conclusão explícita. A API TypeScript de nextTaskAction aceita AbortSignal opcional e exige agent.request-cancellation.v1 para esse modo. Timeout dos três tipos negociados (planejamento de ação, avaliação visual e descoberta de capacidades) envia cancel do request ID; não envia agent_cancel nem repete o cancel RPC recursivamente. Retornos/eventos tardios continuam ignorados.

Provas: isolamento entre pedidos/tarefas e cancelamento permanente com pedidos visuais posteriores; recusa de chamada cancelada antes de criar finish; HTTP sintético parado interrompido e nova proposta externa na mesma tarefa em menos de dois segundos, com objetivo/revisão e falhas preservados; SDK com AbortSignal, timeout, descarte tardio e capacidade ausente. O teste HTTP é de transporte/serviço e não qualidade de modelo, performance de produção ou interação nativa do browser.

Validação: **1.426 testes TS/150 arquivos**, **178 Rust passaram/1 ignorado**, 404 testes TS focados, typecheck, lint (0 erros/15 avisos existentes), build/release e smoke nativo Electron/CDP/Qwen/ShowUI atuais passaram. Planner/avaliador externos continuam fixtures. OpenSpec, matriz e auditoria são registrados no relatório; classificações de origem seguem 5/45/13, com auditoria anterior preservada.

**6.4/4.7 permanecem abertos e o plano segue 12/55.** Este incremento não adicionou o frame ao pedido de planejamento. Antes disso, ainda é necessário reconciliar a corrida em que uma resposta já preparada pode deixar proposta pendente após cancelamento no host; não se presume que uma ação potencialmente entregue/despachada possa ser descartada ou repetida. O contrato e essa fronteira estão em request-cancellation-contract.md. Evidências em `docs/evidence/complete-agent-architecture/request-cancellation/validation.json`.

## Proposta preparada e não entregue — reconciliação de planejamento (2026-10-30)

`agent.undelivered-planning.v1` correlaciona o pedido original à proposta preparada em memória. O host só pode descartá-la com testemunho explícito de resposta não entregue e ação não despachada. Escopo/revisão/pedido precisam corresponder; aprovação já resolvida, resultado operacional ou avaliação impedem o descarte. A confirmação é idempotente, preserva pausa e não devolve orçamento nem conta falha do provider. A 17ª operação possui ACK de tarefa sem autorização de ação.

O SDK bloqueia novo planejamento após abort/timeout até confirmar cancelamento e reconciliação. Recibos malformados são rejeitados antes dos eventos; respostas tardias não alteram estado. Sem capacidade ou sem confirmação, não há retry silencioso. O contrato está em `undelivered-planning-contract.md`.

Validação: **1.435 testes TS/150 arquivos**, **181 Rust passaram e 1 ignorado**, typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Electron/CDP/Qwen/ShowUI passaram. O smoke inclui retenção da resposta real de IPC após o Rust preparar a proposta, cancelamento, reconciliação e novo planejamento na mesma tarefa; esse caso usa planner sintético e não despacha comando browser. Os outros fluxos do smoke continuam usando modelos locais reais e planner/avaliador externo sintéticos. Isso não comprova qualidade de provider real, app instalado/assinado, recuperação de crash ou os três alvos.

Nenhuma tarefa ampla foi fechada: **12/55**. 6.4 ainda exige contexto/imagem autorizada no ciclo externo; 4.7 exige o ciclo completo de recursos; 7.x exige persistência/retomada. Relatório deste incremento: `docs/evidence/complete-agent-architecture/planning-reconciliation/validation.json`. Provas históricas e snapshots anteriores são preservados.

## Frame autorizado na recuperação externa após grounding indisponível (2026-10-30)

`agent.recovery-image.v1` liga uma captura PNG atual ao pedido existente de planejamento. O host prepara o frame apenas após falhas de grounding na mesma revisão e escalonamento justificado, com consentimento e prova de raciocínio visual do modelo de recuperação efetivo. O Rust confere a falha registrada, estado Planning, orçamento, escopo/revisão/geração/fingerprint, identidade da prova e da política, hash e limites de frame. O PNG original segue pelo payload nativo do provider somente no ramo externo, sem armazenamento no estado, ledger ou memória.

O runtime monitora invalidação e aguarda a promise do SDK, inclusive sua reconciliação de cancelamento antes de outro planejamento. Propostas já entregues e invalidadas são descartadas antes de execução; isso agora inclui finish atual ainda não avaliado, sem conclusão fabricada ou devolução de orçamento. O novo contrato está em `recovery-image-contract.md`.

**Prova:** servidor HTTP sintético resolve os três probes e recebe o PNG original no modelo configurado de recuperação. Negativos cobrem escopo/revisão/geração/fingerprint, hash, prova/modelo, consentimento/revisão, PNG/dimensões, pausa e orçamento antes da inferência. SDK e runtime verificam captura sob demanda, ausência de capacidade/consentimento e barreira de reconciliação durante revogação. Fixtures do chat preservam a prova de nenhum screenshot remoto com preferência desativada.

Validação final do incremento: **1.450 testes TS/150 arquivos**, **184 Rust passaram e 1 ignorado**, typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Electron/CDP/Qwen/ShowUI passaram. O smoke usou `OYVYO_SIDECAR_PATH` apontando ao binário release atual e `OYVYO_AUTHORITY_FIXTURE=1`; o comando sem caminho explícito havia selecionado um debug antigo e foi rejeitado por falta de capacidades. Planner/avaliador externo continuam fixtures. O novo repasse visual tem prova de serviço/HTTP/SDK/runtime, não aceite de qualidade com provider real ou fluxo nativo completo de chat.

Nenhum checkbox amplo foi fechado: **12/55**. 6.4 ainda precisa completar contexto relevante e outros casos visuais, além do ciclo integral; 4.7 ainda precisa da matriz de recursos/ciclo de vida. Observação rica, assistência, intervenção, journal/crash, ferramentas/UI, qualidade real e distribuição mantêm seus critérios originais. Relatório e hashes: `docs/evidence/complete-agent-architecture/recovery-image/validation.json`. Não foram alterados os 124 ground truths nem a classificação dos 63 critérios de origem.

## Contexto relevante e leitura adicional de texto renderizado (2026-10-30)

O runtime agora captura até 480.000 unidades UTF-16 de innerText pelo AgentWorld e sanitiza antes de selecionar até 16.000 bytes por termos do objetivo/requisito. Retirou o segundo recorte silencioso de 5.000 caracteres no envio ao Rust. A cobertura declara limite de texto/seleção, frames inacessíveis, shadow roots, possível virtualização e campos omitidos. `agent.page-content.v1` negocia os metadados fechados de contagem/hash/seleção/limitação em agent_observe; Node/Rust os validam e a identidade da observação inclui a evidência selecionada.

Um requisito de observação aceito pelo Rust, tanto proativo quanto após finish, pode pedir nova leitura contextual antes de outra mutação. Consultas são texto de ranking, nunca código/comando ou novo objetivo. Deduplicação e limites por fonte impedem leituras iguais ilimitadas, preservando tarefa/revisão/orçamento do core. A assinatura de página usa o digest sanitizado do texto capturado; trocar trecho não fabrica intervenção humana. O prompt Rust declara seus recortes e aloca seu orçamento total de 7.000 bytes entre strings JSON completas, preservando política/metadados.

**Validação:** 1.469 testes TypeScript em 151 arquivos; 188 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release, OpenSpec estrito, matriz congelada e auditoria passaram. O teste do caminho ativo pede uma tabela depois do recorte inicial e a recebe antes de outra proposta, nos dois gatilhos de reconciliação, sem screenshot, reinício de tarefa ou intervenção humana. Há negativos de contagem/UTF-16/hash/limites/campos desconhecidos e estado preservado após rejeição.

O smoke usou release explicitamente e OYVYO_AUTHORITY_FIXTURE=1. Uma nova fixture lê texto tardio em Chromium real, declara iframe sandbox opaco/shadow/scroll-container e envia duas seleções pelo SDK/IPC ao Rust, que aceita fingerprints distintos. Essa fixture não chama modelo nem executor browser. Os fluxos existentes com Electron/CDP/Qwen/ShowUI e regressão de cancelamento também passaram; planner e avaliador externos continuam sintéticos. Não é aceite de qualidade com provider real nem fluxo completo de chat da consulta adicional.

3.1/3.2/6.4 permanecem abertas: integração de regiões/AX/layout, lookup específico de região/tabela, fonte além do teto/virtualização/iframe inacessível, objetivo longo e contexto integral ainda não estão demonstrados. O objetivo no prompt de ação continua limitado a 1.400 bytes, explicitamente declarado; sua versão completa permanece no estado Rust. A captura maior pode custar mais CPU/latência; não há aprovação de 4.7/10.7/10.8 por este smoke. Nenhum checkbox amplo mudou: **12/55**. Contrato: `page-content-contract.md`; hashes/provas: `docs/evidence/complete-agent-architecture/page-content/validation.json`.

## Estrutura DOM/AX isolada no caminho ativo (2026-10-30)

`PageUnderstandingService.captureForAgent` foi integrado à observação inicial de `runBrowserTask`. Confere perfil/aba, usa AgentWorld e uma referência privada de documento que cerca a coleta DOM/AX, sem fallback ao contexto comum e sem gravar o snapshot bruto em cache compartilhado. Duas leituras do runtime e um contador de mutações do documento raiz invalidam estrutura que mudou durante a coleta, inclusive alterações de atributo sem mudança de texto. O contador não é progresso nem intervenção humana.

`agent.page-structure.v1` transporta regiões, blocos/tabelas, controles/layout/estados e AX sanitizados dentro de content.structure, em referências r-/b-/c-/a- de leitura. IDs de execução/backend e permissões são proibidos. Node/Rust validam digest, epoch, limites, referências/associação de região, geometrias, fontes, confiança e ausência de autoridade. O planner e avaliadores recebem resumos limitados. A estrutura não substitui os alvos vivos da percepção/CDP, a classificação Rust ou consentimento.

Foram corrigidos valores privados truncados nos trechos de DOM/AX: prefixos conhecidos no fim do trecho e variantes normalizadas por whitespace são redigidos antes do transporte. A limitação protected_data_redacted impede imagem no runtime. Também foram corrigidas editabilidade de readonly/aria-readonly/fieldset disabled, estados checkbox ARIA true/false/mixed e a associação de bloco à região ancestral. Não é detecção universal de segredo derivado ou inferência de semântica perfeita.

Validação: **1.503 testes TS/152 arquivos**, **190 Rust passaram e 1 ignorado**, typecheck, lint com 0 erros/15 avisos existentes e build release passaram. O smoke com sidecar release explicitamente selecionado e OYVYO_AUTHORITY_FIXTURE=1 passou em Chromium/CDP reais e verificou captura isolada/transitória DOM/AX, estados readonly/desabilitação herdada/checkbox mixed, negação de perfil incorreto e contador de atributo. As tarefas reais do smoke enviaram estrutura somente de leitura ao Rust pelo caminho ativo. Qwen/ShowUI locais são reais; planner/avaliador externos continuam sintéticos. Uma asserção antiga de igualdade de snapshot foi atualizada para separar a nova epoch de captura de texto/campos, preservando a prova de mudança de destino.

**3.1 permanece aberta** para aquisição unificada dos alvos executáveis com a mesma janela e matriz integral. A captura rica é limitada; o próprio contrato declara parcialidade, ausência de AX e indisponibilidade/coerência. Não comprova todos os frames/shadows/estados dinâmicos nem a qualidade real de respostas. 3.2/4.7 e demais gates de contexto, recursos, chat, recuperação durável, qualidade e distribuição conservam os critérios originais. Nenhum checkbox amplo foi fechado: **12/55**. Contrato em `page-structure-contract.md`; relatório em `docs/evidence/complete-agent-architecture/page-structure/validation.json`.


## Janela comum de aquisição de conteúdo e alvos (2026-10-30)

`agent.observation-window.v1` integra conteúdo, coleta de alvos e estrutura rica na mesma aquisição limitada. Documento/grafo de raízes acessíveis/contador/assinatura material precisam concordar. Mutação provoca descarte e nova tentativa antes de inferência ou despacho; após três mudanças, uma leitura final válida pode seguir com zero alvos e limitação explícita. Falha sem leitura final válida não exporta uma observação antiga. Cancelamento/escopo invalidam imediatamente o cache e respostas CDP tardias não podem repopulá-lo.

A testemunha isolada acompanha também shadow roots abertos e documentos filhos acessíveis. Troca de documento de mesmo texto altera a identidade; trocar somente a seleção textual não fabrica intervenção. SDK/Rust validam schema fechado, nonce/grafo/epoch, limites e contagem contra os nós transmitidos; estrutura disponível deve compartilhar a epoch. Payload inválido é rejeitado antes de alterar tarefa. Zero alvos substitui os IDs anteriores, não comprova ausência de controles ou dependência humana.

O smoke revelou uma falha real: a percepção percorria shadow/frame, mas seu hit-test no documento principal descartava seus controles. A correção percorre raízes, hosts e frames ancestrais, recusando cobertura e transformações de frame não suportadas. A fixture foi posicionada explicitamente no viewport para verificar visibilidade. A execução final exige individualmente os controles shadow/frame após nova aquisição e sua ausência quando um overlay os cobre; não foi enfraquecida a asserção para aceitar qualquer alvo.

**Validação final:** 1.526 testes TS/153 arquivos; 193 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Chromium/CDP com sidecar release explicitamente selecionado passaram. O caminho ativo força uma mutação durante a coleta e comprova retry aceito pelo Rust sem exportar os IDs descartados. Também cobre mutação de atributo em shadow/frame acessíveis. Qwen/ShowUI locais são reais; planner/avaliador externos continuam sintéticos. Não é qualidade de provider real ou aceite instalado/assinado.

O inventário anterior foi preservado em `docs/evidence/complete-agent-architecture/observation-window/baseline-audit-before.json`, com hash correspondente à prova histórica de page-structure. A auditoria atual renova as referências após checks de comportamento, sem promover critérios pelo hash. Classificação 5/45/13 e 124 ground truths preservados. Relatório: `docs/evidence/complete-agent-architecture/observation-window/validation.json`; contrato: `observation-window-contract.md`.

3.1 permanece aberta para a matriz integral de observação. Não se promete atomicidade para canvas, shadow fechado, frames inacessíveis ou mudanças posteriores; actionability no despacho continua necessária. 3.2 ainda requer lookup específico de região/tabela, contexto longo e fontes limitadas/virtualizadas. Custos transitórios e gates de recursos, chat completo, qualidade real, recuperação durável e distribuição permanecem pendentes. Nenhum checkbox amplo mudou: **12/55**.


## Histórico genérico de repetição por evidência material (2026-10-30)

O Rust agora compara propostas contra um histórico próprio, limitado a 4.096 entradas sem eviction, separado do ledger explicativo de 32. A chave combina tipo/parâmetros e alvo semântico; o estado usa conteúdo/campos/nós/estrutura sem IDs e metadados efêmeros de captura. Mudança só na expectativa/requisito é diagnosticada sem liberar a repetição. A → B → A é detectado, mesmo com IDs de coleta novos. Teclas equivalentes e URLs canônicas são normalizadas; coordenadas redundantes de click/type/select com alvo resolvido não criam outra operação. Valores de texto preservam case/espaços. Objetos JSON são ordenados recursivamente para hashing.

O gate fica antes do enqueue e encaminha repetição à política comum. Propostas inválidas não entram no histórico; uma proposta aceita e não entregue pode ser removida somente pelo recibo nativo correlacionado já existente, sem apagar outras entradas ou devolver orçamento. Orientação sem informação nova não o reinicia. No limite, o serviço suspende por ResourceUnavailable antes de inferência em vez de esquecer tentativas antigas. O atalho automático de finish também não recicla a mesma citação indefinidamente.

**Prova:** novos testes de módulo e serviço cobrem identidade/aliases/parâmetros, metadados versus campos/readonly, reformulação de expectativa/requisito, nova evidência/revisão, alternância, orientação sem informação nova e capacidade sem eviction. O serviço real, com planner HTTP sintético, rejeita a ação equivalente sob IDs novos antes do enqueue e aceita uma alternativa; com evidência material nova, aceita a tentativa equivalente. A única proposta aceita consome um passo de orçamento; a rejeitada não adiciona outro. Os dois testes históricos que semeavam somente as assinaturas antigas agora também preparam o histórico que o controlador efetivamente consulta, preservando suas expectativas de bloqueio/recuperação.

**Validação final:** 1.526 testes TS/153 arquivos; 200 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Chromium/CDP com release explícito passaram. O smoke preserva cancelamento/reconciliação de proposta, aquisição de observação, Qwen/ShowUI locais, SPA/autocomplete/calendário e guardas de dados. O planner/avaliador externo continua sintético: é regressão de integração, não prova de qualidade real do novo diagnóstico.

Contrato: `repetition-gate-contract.md`; relatório: `docs/evidence/complete-agent-architecture/repetition-gate/validation.json`. Snapshot anterior preservado nesse diretório, vinculado ao hash do relatório de observation-window. Matriz 124/63 e classificação 5/45/13 permanecem intactas.

**6.1 permanece aberta** para sua matriz integral: ainda existe a regra histórica de ativação SPA, e faltam comprovação de equivalência variada, uso de evidência visual e justificativas verificáveis. O novo gate não admite texto livre como bypass nem promete reconhecer a relevância semântica de toda mudança irrelevante. Ledger completo, assistência, qualidade real e persistência continuam em seus critérios próprios. Nenhum checkbox amplo foi fechado: **12/55**.


## Aposentadoria da guarda SPA e continuidade do gate genérico (2026-10-30)

Foi removido `is_duplicate_spa_activation`, o estado `successful_spa_target` e sua atualização baseada no relato operacional pageChanged/papel/nome. A repetição passa pelo histórico genérico; entrega continua sendo decidida pela avaliação independente do objetivo. O prompt de reparo agora trata repeated_material_action e permite nova tentativa somente com nova evidência material, preservando objetivo/controles atuais. O teste isolado da regra removida foi substituído por prova de serviço que cobre tab/menuitem/link/button/div/papel vazio, com IDs novos e estados materiais iguais/diferentes.

O serviço também exige Planning antes de inferência, depois de conferir ação, efeito e conclusão pendentes. Tarefas terminais, suspensas, pausadas ou aguardando ajuda não podem iniciar novas propostas. Executing/WaitingApproval sem a respectiva proposta também são recusados. Testes verificam estado/orçamento/contadores intactos em oito estados e que uma conclusão proativa aceita não volta a chamar o modelo. O negativo de imagem durante pausa agora espera task_not_plannable, mantendo a proibição de transporte antes da validação da imagem.

O histórico de repetição recebe opcionalmente o hash do frame de recuperação somente depois das checagens nativas existentes de escopo, autorização, capacidade, motivo de recuperação, geração/fingerprint, integridade, tamanho e orçamento. Um frame ainda não usado pode acrescentar informação sem mudança DOM; reutilizar um frame anterior após outro frame, ou retirar a imagem, não apaga a repetição. O serviço registra a identidade do frame usado na proposta aceita, sem pixels/base64 no ledger. O digest identifica bytes: não se afirma equivalência perceptual entre recodificações nem progresso por qualquer diferença na imagem.

**Validação final:** 1.526 testes TS/153 arquivos; 201 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Chromium/CDP com release explícito passaram. A suíte nativa preserva clique único, conclusão proativa, autocomplete/calendário, grounding ShowUI e guardas adversariais/cancelamento/aquisição. Qwen/ShowUI são locais reais; planner/avaliador externos permanecem sintéticos, portanto não há aceite de qualidade real por esse smoke. OpenSpec estrito, matriz congelada e auditoria passaram.

Contrato atualizado: `repetition-gate-contract.md`; relatório/hashes: `docs/evidence/complete-agent-architecture/repetition-retirement/validation.json`. Snapshot anterior preservado no diretório da prova, ligado ao relatório anterior. Foram atualizadas as razões de três critérios de origem que ainda descreviam a guarda aposentada, sem promover sua classificação. 124 cenários/63 origens e 5/45/13 preservados.

**6.1 continua aberta** para equivalência integral, novidade visual semântica e justificativas verificáveis. Ledger completo, assistência, journal/retomada, ferramentas/UI, avaliações reais e distribuição conservam seus critérios próprios. Nenhum checkbox amplo foi fechado: **12/55**.


## Identidade de pixels decodificados na repetição visual (2026-10-30)

O hash original de PNG continua protegendo integridade/transporte. Para repetição, o Rust agora decodifica o frame autorizado e usa identidade de amostras RGBA16/dimensões com domínio versionado, sem depender de compressão, filtros ou metadados de texto. Expande paleta/tRNS/grayscale sub-byte, preserva 16 bits e normaliza alpha ausente; RGB completamente invisível sob alpha zero não cria informação nova. PNG original permanece no payload do modelo; somente o digest interno entra no histórico volátil. Nenhuma operação/campo de protocolo foi adicionada.

A decodificação ocorre após as guardas nativas já existentes. Confere framing completo, dados/checksums, tamanho/dimensões e rejeita animação/truncamento/dados posteriores. Há orçamento interno de decoder e teto separado de buffer, ambos 64 MiB; não são teto global de RSS. Cancelamento é conferido antes/depois da leitura e durante hashing, preservando request_cancelled/task_cancelled. Não se promete abort instantâneo dentro de descompressão síncrona. Dependência png fixada em 0.18.1, com transitivos/checksums no lockfile; gates de recursos/desempenho/distribuição continuam pendentes.

O decoder revelou CRC inválido no IDAT da antiga fixture de 1×1. Corrigi apenas seu CRC nas fixtures positivas de serviço/protocolo/SDK/runtime, preservando pixels e comprimento; mantive o original como negativo específico. Não desativei checksum. A prova HTTP do serviço usa o PNG original correto no modelo configurado e verifica que o gate guarda identidade decodificada distinta do SHA-256 de transporte.

**Validação final:** 1.526 testes TS/153 arquivos; 208 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Chromium/CDP com release explícito passaram. Sete novos testes cobrem recodificação, layouts/profundidades, paleta/transparência/sub-byte, mudanças reais de amostras/dimensões, RGB invisível, corrupção/framing/animação/limites/cancelamento e a fixture antiga inválida.

O smoke exportou explicitamente uma captura de sua página loopback sintética para arquivo exclusivo com mode 0600. Depois de o smoke encerrar com sucesso, o teste Rust full_frame_lossless_reencoding_preserves_decoded_identity foi executado com OYVYO_PIXEL_FRAME_FIXTURE_PATH apontando a esse arquivo e passou. A execução padrão do teste usa imagem gerada; o log e hash separados identificam a execução Chromium real. O arquivo sintético preservado está em `docs/evidence/complete-agent-architecture/visual-pixel-identity/chromium-frame.png`. Isso comprova leitura/recodificação do frame Chromium pelo decoder, não transporte integral de recuperação pelo chat ou avaliação semântica de modelo.

Contrato: `visual-pixel-identity-contract.md`; relatório: `docs/evidence/complete-agent-architecture/visual-pixel-identity/validation.json`. Snapshot anterior preservado no mesmo diretório e vinculado ao relatório de repetition-retirement. Auditoria/matriz/OpenSpec mantêm sua validação estrita, sem alterar 124 cenários/63 origens ou classificação 5/45/13.

**6.1 permanece aberta**: mudança de amostras não prova relevância para o objetivo, e equivalência perceptual entre perfis/novidade semântica/justificativas ainda requerem comprovação. Limites medidos, assistência/ledger, journal/retomada, chat/qualidade real e distribuição conservam seus critérios originais. Nenhum checkbox amplo foi fechado: **12/55**.


## Avaliação separada de justificativa antes de repetir (2026-10-30)

Operação já tentada não é mais liberada apenas por diferença no estado material. Depois de bloquear o estado inalterado, o Rust solicita outra avaliação de raciocínio para uma operação com histórico, com objetivo/operação/identidade dos parâmetros/expectativa/requisito e evidência anterior/atual delimitados. Usa o mesmo papel/modelo selecionado, em outra chamada; não se alega independência estatística. Valores privados dos parâmetros ficam omitidos. Avaliação textual não confirma mudança somente visual.

O Rust exige contrato fechado/correlacionado, geração posterior, fingerprint distinto, citações exatas nos trechos apresentados, citação nova ausente do contexto anterior retido, limites e explicação. Respostas favoráveis sem fatos, com autoridade extra, redação, scaffolding, geração errada ou evidência inventada não autorizam o retry. O julgamento causal do avaliador ainda precisa de qualidade real: citações verdadeiras não o tornam infalível. A proposta segue às guardas normais de risco, consentimento, execução, efeito e entrega.

O contexto anterior é privado/volátil: no máximo oito fontes recentes, com até 16.000 bytes de texto selecionado e 8.000 de campos já minimizados pelo host. Revisar objetivo elimina esses contextos sem apagar identidades/orçamentos. Fonte indisponível/cortada não é fabricada para liberar replay. Prompt de até 7.000 bytes considera escape JSON e declara recortes. Proof em proposta aceita contém hashes/correlação/operação/assessor; não citações/explicação brutas. O resumo compacto do ledger informa a avaliação justificada. Não há nova operação pública.

**Provas:** serviço com HTTP sintético cobre seis tipos de controle, nova informação com avaliação separada/prova aceita e estado inalterado bloqueado antes de avaliar. Negativos de relógio irrelevante, quote inventada, correlação obsoleta e cache ausente chegam à investigação alternativa sem gastar o passo bloqueado. Contratos cobrem autoridade extra, redação, evidência já conhecida, truncamento e prompt adversarial no orçamento. Cache limitado/limpeza preservam as identidades históricas.

O teste antigo de ciclo externo reutilizava wait após efeito incerto; agora propõe uma investigação diferente com scroll de 400 pixels, preservando os asserts de atribuição, contexto/orçamento e ausência de falsa falha local. Não se chama esse caso de justificativa para repetir wait. A fixture do smoke declara uncertain se receber a nova pergunta, sem simular avaliação semântica de qualidade.

**Validação final:** 1.526 testes TS/153 arquivos; 214 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Chromium/CDP/Qwen/ShowUI com release explícito passaram. Planner/avaliador externos continuam sintéticos. Matriz, auditoria e OpenSpec estrito passaram, sem alterar os 124 ground truths/63 origens ou classificação 5/45/13.

Contrato: `retry-justification-contract.md`; relatório/hashes: `docs/evidence/complete-agent-architecture/retry-justification/validation.json`. Snapshot anterior preservado e vinculado ao relatório de visual-pixel-identity. **6.1/6.2 continuam abertas** para equivalência integral de alvos/parâmetros, testemunho visual apropriado, qualidade causal/diagnóstico e matriz completa de estratégias. Cancelamento integral, recursos, privacidade, journal/chat real e distribuição mantêm seus gates próprios. Nenhum checkbox amplo foi fechado: **12/55**.


## Identidade de alvo por Element e alias semântico (2026-10-30)

A percepção agora cria nonce opaco de 128 bits por Element em WeakMap do AgentWorld, sem atributo DOM ou valor fornecido pela página. Mantém identidade do mesmo objeto após mudar valor/foco/rótulo/estado/geometria; substituição recebe nonce novo. O runtime vincula à identidade do documento da janela consistente em node_id reservado. agent.target-identity.v1 é exigida pelo caminho ativo; SDK/protocolo/serviço validam formato, escopo e unicidade antes de alterar a observação. Namespace reservado malformado, inclusive variação de caixa, não vira legado silenciosamente. Captura estrita recusa nonce ausente/duplicado; IDs legados fora do namespace preservam compatibilidade semântica.

O gate correlaciona por chave semântica ou alias privado, dentro da mesma revisão. A identidade da operação não inclui mais valor/foco/estado editável/expandido/lista dinâmica de campos; esses continuam evidência material. O alias encontra o mesmo objeto mesmo quando o rótulo ou posição muda, e a chave semântica conserva associação de substituições equivalentes. Comando/parâmetros diferentes não são fundidos. Estado diferente continua exigindo a avaliação de justificativa; nenhum alias autoriza ação.

O despacho permanece por target_id numérico da observação atual, proposta autorizada e actionability ao vivo. A limpeza remove também o mapa de referências de execução no contexto isolado, além do cache host, sem apagar a relação fraca dos elementos ainda conectados. Não há fallback de coordenadas nem recuperação de um ID de execução antigo pelo nonce.

**Prova:** novos testes de codec/SDK/Rust cobrem documento estrangeiro, ausência de janela/capacidade, duplicatas, namespace/caixa inválidos e legado. Regressões do gate cobrem valor/rótulo/geometria diferentes no mesmo elemento, substituição semanticamente equivalente e parâmetros distintos. Uma regressão de serviço usa observações escopadas com renomeação do mesmo alvo, exige avaliação separada e, após uncertain, aceita somente outra investigação. A tentativa com documento estrangeiro conserva fingerprint/estado anteriores.

**Validação final:** 1.542 testes TS/154 arquivos; 219 Rust passaram e 1 ignorado; typecheck, lint com 0 erros/15 avisos existentes, build release e smoke Chromium/CDP/Qwen/ShowUI passaram. Chromium real confirma nonce estável após valor/foco/estado, nonce novo após clone/substituição e mapa de execução vazio na limpeza. As observações reais de runBrowserTask levam node_id escopado e são aceitas pelo release Rust. O smoke final também envolve a fixture de substituição em IIFE para não manter uma referência global do próprio teste ao elemento removido. Planner/avaliador externos continuam sintéticos; não é prova de qualidade real ou GC/RSS.

Contrato: `target-identity-contract.md`; relatório/hashes: `docs/evidence/complete-agent-architecture/target-identity/validation.json`. Snapshot anterior preservado e vinculado ao relatório de retry-justification. Matriz 124/63 e classificação 5/45/13 preservadas; validações de auditoria/OpenSpec passaram.

**6.1/3.4 permanecem abertas**: intenção equivalente não é reconhecida universalmente quando substituição muda simultaneamente vários sinais; matching conservador pode exigir avaliação de alvos distintos parecidos. Falta matriz integral de equivalência/actionability, testemunho visual/qualidade real e os demais gates originais de privacidade, recursos, retomada e distribuição. Nenhum checkbox amplo foi fechado: **12/55**.

## Recuperação visual correlacionada e fechamento do mecanismo 6.1

A extensão negociada `agent.recovery-image-pair.v1` e a justificativa visual v2 completam o mecanismo descrito em 6.1. O Rust valida o anterior contra testemunha privada, envia-o somente à revisão separada e armazena prova compacta. O host mantém no máximo um anterior volátil após falha de grounding reconhecida, sem encadeamento ou uso após mudança de política/objetivo/atividade. O critério foi conferido em `repetition-gate-closure-review.md`, preservando qualidade real e diagnóstico nos seus próprios gates. Estado consolidado: 13/55; origens: 5 implementadas, 45 parciais e 13 sem prova.

Passaram 1.551 testes TypeScript em 154 arquivos, 223 Rust com um ignorado, typecheck, lint sem erros (15 avisos existentes), build release e smoke Electron/CDP/Qwen/ShowUI. O novo serviço HTTP sintético cobre atual sozinho e par exato em avaliação separada; não representa qualidade real do modelo. A primeira suíte completa revelou apenas auditoria defasada; após as provas de comportamento, ela foi renovada e a suíte completa passou. O relatório `docs/evidence/complete-agent-architecture/visual-retry-review/validation.json` registra hashes de fontes/binário e logs. O snapshot anterior permanece em `baseline-audit-before.json` nesse diretório. Aceite geral permanece `not-attested`; nenhuma publicação ou commit foi realizado.

## Ledger de evidências, diagnóstico e sinais entre chamadas — fechamento 6.2

`recovery_diagnosis.rs` identifica operação/estado material e sua base observável, projeta diagnóstico nativo com expectativa anterior e trecho do cache antes da ação para comparação com a observação corrente. Preserva até 32 sinais/rejeições tipados entre chamadas, sem confundi-los com execução/efeito; reformulação não reinicia sequência, falhas ou histórico. Uma alternativa sem fonte é recusada antes do enqueue; retorno navegado usa apenas navegação da mesma revisão com operação e efeito registrados. O ledger recente prioriza os últimos registros dentro do orçamento existente do prompt.

Passaram 227 testes Rust (um ignorado), 1.551 TypeScript em 154 arquivos, typecheck, lint sem erros (15 avisos existentes), build release e smoke nativo Electron/CDP/Qwen/ShowUI. O teste HTTP verifica os payloads efetivamente recebidos, bloqueio de destino inventado, alternativa observada, expectativa e observações antes/depois, contadores preservados e rejeição visível numa chamada posterior. Os testes de limite/revisão/resultado desconhecido e prompt grande/adversarial passaram. Esse assessor/planner é sintético e não prova qualidade semântica de provider real.

`recovery-diagnosis-closure-review.md` confere o critério de 6.2; relatório em `docs/evidence/complete-agent-architecture/recovery-diagnosis/validation.json`. O snapshot anterior foi preservado nesse diretório. Progresso 14/55, sem alterar 124 ground truths/63 critérios de origem. A auditoria tem 65 fontes e 16 estágios ativos; qualidade real, privacidade integral, recuperação externa/assistência, journal/crash e distribuição permanecem pendentes. Nenhum commit ou publicação foi feito.

## Imagem de recuperação além de grounding — incremento de 6.4/4.7

`agent.recovery-evidence.v1` negocia motivos tipados para efeito/entrega inconclusivos e avaliação indisponível. O runtime precisa ter demandado visão na avaliação; o Rust exige a testemunha correlacionada de cada motivo, além de estado, escopo, consentimento, capacidade, modelo efetivo e orçamento. Motivo desconhecido, fonte futura/divergente, revisão incompatível e sucesso já confirmado não autorizam envio. O motivo padrão continua omitido no wire para compatibilidade. Avaliação válida posterior remove a testemunha de indisponibilidade e uma avaliação estruturada suficiente remove a demanda antiga do host.

Passaram 1.563 testes TypeScript em 154 arquivos, 229 Rust com um ignorado, typecheck, lint sem erros (15 avisos existentes), build release e smoke nativo Electron/CDP/Qwen/ShowUI. O planner/assessor externo do smoke é sintético. Testes de serviço recebem PNG original nos três novos motivos com testemunha nativa; testes de runtime cobrem acionamento sem grounding, falta de capacidade/consentimento e motivo superado sem captura. Os testes não atestam qualidade causal de um modelo real.

Contrato em `recovery-evidence-contract.md`; relatório em `docs/evidence/complete-agent-architecture/recovery-evidence/validation.json`, com snapshot anterior preservado. 6.4/4.7 permanecem abertas: falta fechar a matriz integrada de estados/contextos e separar erro de transporte/provider de rejeição de planejamento, além dos gates originais de recursos, qualidade real e distribuição. Progresso mantido em 14/55; nenhum ground truth ou critério de origem foi alterado.

## Contadores próprios e atribuição de esgotamento — incremento de 6.4

`agent.recovery-counters.v1` negocia failure_breakdown somente com contexto/ACK correlacionados. Erro da chamada lógica ao provider de planejamento e proposta rejeitada têm totais e contadores por rodada próprios; os agregados/limites anteriores permanecem. O SDK confere campos, versões, somas saturadas e monotonicidade antes de atualizar contexto/eventos; ausência em cliente antigo não vira zero presumido. O runtime consome os valores como diagnósticos, sem conceder execução.

Propostas recebidas sem execução não bastam para liberar ajuda por esgotamento. Saídas inválidas não são diagnosticadas como provider indisponível; causas mistas permanecem distintas. Testes HTTP com 503 versus ação inválida exercitam a classificação, rodada nova preserva totais e sinais de efeito/grounding/refutação não entram como falha de provider. A matriz existente de 360 combinações exige também contadores próprios intactos.

Passaram 1.582 testes TypeScript em 154 arquivos, 234 Rust com um ignorado, typecheck, lint sem erros (15 avisos existentes), build release e smoke nativo Electron/CDP/Qwen/ShowUI. O smoke verifica negociação e consumo real dos novos metadados pelo runtime via IPC; o planner/assessor externo continua sintético. O contrato e limites estão em `recovery-counters-contract.md`; relatório em `docs/evidence/complete-agent-architecture/recovery-counters/validation.json`. O snapshot anterior foi preservado.

6.4 permanece aberta para o ciclo/contexto visual completo: o host hoje promove anterior após falha de grounding antes do despacho; ainda é necessário fechar o vínculo e a retenção dos frames de tentativas visuais executadas para justificativas posteriores, além da matriz integrada correspondente. Política completa de assistência 6.5, demais contratos/privacidade/observação/avaliação, journal, qualidade real e distribuição mantêm seus gates. Progresso 14/55 e classificações de origem 5/45/13; nenhum cenário ou critério foi reduzido e nenhum commit/publicação foi realizado.

## Frame anterior executado vinculado pelo Rust — incremento de 6.4/3.3/4.7

`agent.before-frame-witness.v1` vincula metadados de transporte do par original à expectativa nativa pendente da tentativa executada. Confere escopo/gerações/PNG/hash, política e capacidade; cancelamento ou mudança de fase impede commit. O SDK rejeita metadados estrangeiros/ausentes/extra e guarda no máximo 32 testemunhos sem pixels. O host preserva um único candidato transitório até o ACK, promove-o somente com testemunho/prova/política/atividade/origem atuais e não forma cadeias de imagens. O contrato está em `before-frame-witness-contract.md`.

Passaram 1.609 testes TypeScript em 155 arquivos, 235 testes Rust com um ignorado, typecheck, lint sem erros (15 avisos existentes), build release e smoke Electron/CDP/Qwen/ShowUI. O teste nativo atravessa execução → par transportado → efeito incerto → recuperação com par → reviewer separado; verifica que o planner só recebe o frame atual. Os seis cenários de host cobrem testemunho válido/ausente, hash estrangeiro, prova renovada, capacidade ausente e revogação. O smoke vincula o PNG pré-ação real do Chromium à expectativa pendente pelo SDK e binário release. A primeira tentativa do comando sem path explícito escolheu um debug antigo; a execução registrada aponta explicitamente a `target/release/oyvyo-agent`.

O relatório está em `docs/evidence/complete-agent-architecture/before-frame-witness/validation.json`; o snapshot anterior confere com o relatório de `recovery-counters`. A auditoria renovada cobre 69 fontes e 17 etapas, com classificação 5/45/13 e aceite `not-attested`. Não há promoção de fixture sintética a prova de qualidade de modelo real ou pacote instalado.

6.4 continua aberta: ainda falta o mesmo fluxo Chromium atravessar a promoção do host até a revisão posterior do par autorizado. Os testes separados do host e serviço não substituem essa integração. Demais critérios de observação/lifecycle/recursos, assistência, journal, qualidade e distribuição continuam abertos. Progresso 14/55; nenhum cenário/ground truth foi alterado e nenhum commit/publicação foi realizado.

## Ciclo Chromium do par executado — fechamento 6.4

`smoke_browser_runtime.cjs` agora exercita o mesmo fluxo Chromium host/SDK/Rust: primeira ação real CDP prepara um pré-requisito; avaliação visual sintética incerta preserva entrega pendente; o frame anterior testemunhado é promovido pelo host; o planner recebe apenas a imagem atual; o reviewer separado recebe antes+atual, confere o SHA original e devolve justificativa v2; o gate permite a segunda tentativa e a entrega final é conferida na página. São exatamente duas propostas/cliques/avaliações com par e uma revisão visual independente. Um segundo sidecar sem modelos carregados torna o escalonamento determinístico, sem mudar os modelos instalados.

O smoke geral passou com Qwen/ShowUI reais e planner/assessor sintéticos. A revisão em `external-recovery-closure-review.md` confronta cada parte de 6.4 com os testes nativos de autorização, execução/efeito correlacionados (360 combinações), indisponibilidade, propostas não executadas, contadores próprios e cancelamento, além da nova integração visual. O mecanismo 6.4 está concluído; assistência 6.5 e demais critérios continuam abertos. Progresso 15/55, 40 abertas; origens 5/45/13 e aceite `not-attested`. Nenhum cenário congelado foi alterado. Relatório do candidato em `docs/evidence/complete-agent-architecture/executed-recovery-pair/validation.json`; snapshot anterior preservado e conferido com o relatório de `before-frame-witness`.

Revisão de origem do incremento: `unify-agent-verification-and-recovery:6.3` é promovido a implementado com a matriz comum e prova integrada de escalonamento antes ausente; contagens atuais 6/44/13, sem alterar os 63 critérios ou checkboxes históricos.

## Teto acumulado de planejamento — incremento de 6.5

O limite de ações não encerrava rodadas sucessivas sem despacho: orientação preservava totais, mas reabria a janela de reparos. O Rust agora mantém um teto acumulado de chamadas lógicas de planejamento e revisão, sem refill por rodada/orientação/intervenção/revisão do objetivo. Suspende com `global_planning_budget` antes de nova chamada, sem ajuda automática. Retomada explícita no mesmo perfil/aba pode ampliar o limite com uso preservado. SDK negocia o novo motivo e o host o apresenta separadamente do teto de ações. Contrato: `global-planning-budget-contract.md`.

O smoke real de SDK/Rust release atravessa 32 chamadas acumuladas sem nenhuma ação, novas rodadas por orientação, suspensão, retomada explícita e total preservado em 36. O caso visual também mantém o reviewer independente dentro do teto de planejamento. A prova não equivale a qualidade de modelo real: o segundo sidecar não carrega modelos e o assessor externo do smoke geral é sintético.

6.5 permanece aberta: falta completar a evidência central de contribuição exclusivamente humana e a recusa de ajuda enquanto existe investigação segura fundamentada, com integração e gates correspondentes. Totais 15/55, 40 abertas; origens 6/44/13, aceite `not-attested`. Journal durável deve preservar também os novos campos, conforme 7.3/7.4. Relatório em `docs/evidence/complete-agent-architecture/global-planning-budget/validation.json`.

Validação deste incremento: 1.612 testes TypeScript em 155 arquivos; 238 Rust passaram e um foi ignorado; typecheck, lint sem erros (15 avisos existentes), build release e smoke nativo passaram. A compilação release final conserva exatamente o hash do binário usado no smoke. A auditoria renovada cobre 71 fontes e 18 etapas; nenhuma tarefa adicional foi marcada.

## Proposta de assistência revisada independentemente — incremento de 6.5

`request_help` é agora uma proposta interna do planejador, interceptada antes de ID/enqueue/execução. Um reviewer separado, com schema fechado e escopo atual, pode reconhecer contribuição exclusivamente humana com citação/pergunta específica, indicar uma investigação fundamentada de risco read/reversible ou manter incerteza. Rust conserva apenas hashes do testemunho humano e recusa substituição da mensagem ou outra geração. Autenticação/configuração usam mensagens nativas sem pedir credenciais pelo chat. Proposta e revisão consomem o teto acumulado existente. O contrato e limites estão em `assistance-review-contract.md`.

A matriz de serviço HTTP sintético cobre human/investigate/stale/uncertain/unsafe-question/unsafe-action. Dependência revisada pode pedir a contribuição sem quota de reparos inúteis; investigação passa pelos gates normais e não pede ajuda. O smoke Chromium/SDK/Rust release cobre pergunta específica com zero cliques e cancelamento sintético da fixture, ou investigação com um clique CDP e entrega verificada sem ajuda. Cada caso exige uma proposta/reviewer. As avaliações externas são sintéticas; o segundo sidecar não carrega modelos.

A tarefa 6.5 permanece aberta para substituir/conferir a saída genérica por esgotamento/refutação/indisponibilidade baseada em contadores com evidência central das alternativas seguras e contribuição humana específica. Não declarar essa política completa apenas pela rota explícita de proposta. Totais 15/55 e origens 6/44/13 preservados; nenhum cenário congelado alterado. Relatório em `docs/evidence/complete-agent-architecture/assistance-review/validation.json`.

Validação do incremento: 1.612 testes TypeScript em 155 arquivos; 244 Rust passaram e um foi ignorado; typecheck, lint sem erros (15 avisos existentes), build release e smoke Chromium/SDK/Rust passaram. A auditoria renovada cobre 73 fontes e 19 etapas. Fixtures externas continuam sintéticas e não concedem aceite real; nenhum checkbox adicional foi fechado.

## Política central de assistência — fechamento 6.5

Saídas por falhas/esgotamento agora têm uma revisão independente final sob o teto acumulado. Contadores, outage, sugestão não executada ou flag Refuted não concedem ajuda. recovery_exhausted exige reviewer atual com contribuição específica e estratégia externa executada/refutada no ledger. Investigação read/reversible continua pelos gates normais; revisão indisponível/inconclusiva/obsoleta suspende resource_unavailable, sem declarar dependência humana. Testemunho em fase suspensa/terminal ou mensagem substituída não reabre ajuda. Runtime exige `agent.assistance-policy.v1` antes de iniciar.

A matriz nativa terminal cobre sete modos, incluindo refutação criada pelas APIs reais de proposta/resultado/observação/efeito e tentativa de grant apenas por flag agregada. Chromium/SDK/Rust release cobre duas propostas explícitas e três saídas terminais: pergunta específica, investigação com CDP/entrega verificada ou suspensão sem ajuda. O teto global usa perguntas revisadas entre rodadas: 32 chamadas sem ação, suspensão e extensão explícita com total preservado 34. Os cinco testes históricos que esperavam ajuda apenas por falha do modelo foram reconciliados para suspensão honesta, preservando proibição de despacho, tarefa e contadores separados.

`assistance-policy-closure-review.md` confere cada cláusula e fecha 6.5. Critérios de origem :6.5/:6.6 de unify-agent-verification-and-recovery promovidos com prova de comportamento, sem mudar origens/cenários/ground truths. Progresso 16/55, 39 abertas; origens 8/42/13, aceite not-attested. Relatório em `docs/evidence/complete-agent-architecture/assistance-policy/validation.json`. Modelos/reviewers externos continuam sintéticos; qualidade real, UI/chat/persistência e distribuição mantêm seus gates.

Validação final do incremento: 1.614 testes TypeScript em 155 arquivos; 245 Rust passaram e um foi ignorado; typecheck, lint sem erros (15 avisos existentes), build release e smoke nativo passaram. Auditoria atual: 75 fontes, 20 etapas, 8/42/13; OpenSpec estrito e matriz 124/63 válidos. O gate normal de ação/repetição/autorização/despacho conserva exatamente o conteúdo do candidato anterior validado; a edição automática excessiva foi recuperada de checkpoint com SHA conferido antes das regressões. Nenhum commit/publicação realizado.

## Família de resposta e ação aceitas atomicamente — incremento de 1.2

O cliente reconhecia tipos conhecidos de resposta sem vincular sua família à operação enviada; alguns métodos só recusavam o tipo após promover ACK/recuperação/lifecycle. A tabela de 17 operações agora é conferida no recebimento. Ação usa predicado compartilhado antes da promoção, com primitiva/campos/risco/permissão/dependência, precisão/limites de inteiros e expectativa negociada. Um resultado de tarefa ausente precisa corresponder ao ID consultado.

Testes SDK exercitam três respostas de família trocada, nove metadados de ação inválidos e tarefa ausente estrangeira, com contexto/lifecycle intactos. task_response_parity.test.ts confere cobertura/nomenclatura do consumidor com os enums do produtor Rust por AST. Contrato: `response-correlation-contract.md`.

1.2 permanece aberta: ainda deve ser conferida a aceitação antes da promoção dos retornos de efeito/entrega, cujos validadores semânticos/correlação também existem nos métodos após a espera do RPC, além do fechamento de todos os domínios/round-trips. Totais 16/55 e origens 8/42/13 preservados. Relatório em `docs/evidence/complete-agent-architecture/response-correlation/validation.json`; nenhum cenário congelado ou critério foi reduzido.

Validação do incremento: 1.628 testes TypeScript em 156 arquivos, 245 Rust passaram e um foi ignorado; 367 testes focados, typecheck, build release, lint sem erros (15 avisos existentes) e smoke Chromium/SDK/Rust passaram. O ajuste de estilo do regex de paridade foi reconferido no teste específico. Auditoria renovada: 77 fontes, 21 etapas; nenhuma tarefa adicional ou critério de origem promovido.

## Efeito/conclusão antes da promoção — incremento de 1.2

O SDK valida correlação e decisão dos retornos antes de promover ACK/recuperação/lifecycle, reutilizando o mesmo validador nos métodos públicos. Os 26 casos novos usam transporte simulado e não representam avaliação com modelo real. Remover temporariamente só a guarda antecipada faz 22 falharem por contexto promovido antes da rejeição; quatro permanecem protegidos por guardas genéricas. A guarda foi restaurada. Contrato: `assessment-reply-acceptance-contract.md`; evidência do candidato: `docs/evidence/complete-agent-architecture/assessment-reply-acceptance/validation.json`. A 1.2 continua aberta para os domínios restantes; progresso preservado em 16/55.

Verificações do incremento: 1.654 testes TypeScript em 156 arquivos; 245 Rust passaram e um teste opt-in ficou ignorado; typecheck, lint (zero erros/15 avisos anteriores), build release e smoke Chromium/CDP/Qwen/ShowUI passaram. Os avaliadores externos do smoke permanecem sintéticos. Matriz preservada em 124 cenários/63 origens, auditoria com 78 fontes/22 estágios e classificação 8/42/13, sem aceite geral.

## Semântica de operação antes da promoção — incremento de 1.2

`validateTaskReplySemantics` valida decisões/fases/recibos antes de promover contexto e eventos. 28 corrupções após ACK válido preservam recuperação/lifecycle; retirar só essa chamada faz 19 falharem por promoção indevida e nove continuam protegidas por outras guardas. Quatro testes positivos preservam rotas/estados terminais legítimos. Contrato: `operation-reply-acceptance-contract.md`; relatório do candidato: `docs/evidence/complete-agent-architecture/operation-reply-acceptance/validation.json`. Transporte dos novos testes é simulado; 1.2 permanece aberta e o total permanece 16/55.

Verificações do incremento: 1.686 testes TypeScript em 156 arquivos; 245 Rust passaram e um opt-in ignorado; typecheck, lint (zero erros/15 avisos existentes), build e smoke Chromium/CDP/Qwen/ShowUI passaram. Avaliadores externos permanecem fixtures. A auditoria registra 79 fontes/23 estágios e conserva origens 8/42/13, sem aceite geral.

## Hello/capacidade efetiva antes dos eventos — incremento de 1.2

Validação compartilhada confere hello/capacidade antes de aplicar lifecycle/cache. 17 corrupções de capacidade/falha preservam estado ready, cache vazio e ausência de frame no transporte; sem a chamada antecipada, 16 falham por promoção indevida. Quatro casos de hello verificam callbacks sem disponibilidade transitória; um teste prova cópia defensiva de resolução, reuse e getter do cache. Fontes restauradas após a mutação. Contrato: `capability-reply-acceptance-contract.md`; evidência: `docs/evidence/complete-agent-architecture/capability-reply-acceptance/validation.json`. 1.2 segue aberta para revisão de fechamento/prova nativa bidirecional, sem promover critério de qualidade real.

Verificações do incremento: 1.704 testes TypeScript em 156 arquivos; 245 Rust passaram e um opt-in ignorado; typecheck, lint (zero erros/15 avisos existentes), build e smoke Chromium/CDP/Qwen/ShowUI passaram. O smoke aceitou a capacidade nativa no novo validador; avaliações externas continuam sintéticas. Auditoria: 80 fontes/24 estágios, origens 8/42/13 e aceite não atestado.

## Fechamento conjunto de contratos — 1.2 concluída

O novo verificador usa SDK e release Rust reais para trocar mensagens das 17 operações com sucesso em cada família. Confere revisão, ação, autorização ask/aprovação, recibo operacional v2, efeito/impacto com antes/depois, recusa de replay, pending/próximo requisito, suspensão/retomada, conclusão, descarte, cancelamento, assistência revisada, escopo e capacidade embedded. Planejador/observações/recibos são fixtures; não há executor de browser. `contracts-closure-review.md` mapeia todos os domínios às provas positivas/negativas/legadas existentes. `docs/evidence/complete-agent-architecture/contracts-closure/contract-proof.json` identifica fontes, SDK e binário; relatório final em validation.json no mesmo diretório. Fechada somente 1.2 e promovidas somente origens proativas 1.1/1.4: 17/55 e 10/40/13.

Verificações de fechamento: 1.704 testes TypeScript em 156 arquivos, 245 Rust e um opt-in ignorado; typecheck e lint (zero erros/15 avisos anteriores) passaram. A troca nativa das 17 operações foi repetida com o mesmo SDK/binário do incremento anterior. Não houve mudança de fonte de produção: build e smoke Chromium/CDP anteriores são reutilizados somente porque os hashes de fonte/SDK/binário conferem. OpenSpec e matriz 124/63 passaram; auditoria passa com 83 fontes, 24 estágios e classificação 10/40/13.

## Log de sessão minimizado — incremento de 2.6

`agent_diagnostics.ts` aplica fronteira de campos/códigos, HMAC privado de sessão para correlação e escrita de arquivo novo com0600. O sink do main usa essa função; o chat deixa de imprimir o plano completo. Quatro testes verificam arquivo real temporário, ausência de conteúdo bruto, identificadores opacos estáveis, códigos não confiáveis e tipos inválidos. Contrato: `diagnostic-minimization-contract.md`; relatório: `docs/evidence/complete-agent-architecture/diagnostic-minimization/validation.json`. Não há migração/remoção de logs antigos; 2.6 continua aberta com17/55.

Verificações do incremento: 1.708 testes TypeScript em157 arquivos,245 Rust e um opt-in ignorado; typecheck,lint (zero erros/15 avisos existentes),build e smoke Chromium/CDP/Qwen/ShowUI passaram. O teste de arquivo temporário verifica diretamente a ausência do marcador privado e modo0600; o smoke do runtime não inicia o main completo nem atesta a migração de logs. Matriz preservada124/63; auditoria86 fontes/25 estágios,origens10/40/13.

## Exceções e feedback operacional minimizados — 2.6 parcial

`agent_failure.ts` evita copiar mensagens, stacks e nomes arbitrários de exceções. Executor/tarefa/chat usam mensagens fixas e o cliente reduz stderr a bytes/código. Descrições operacionais não interpolam URL, texto, seleção ou consulta. Testes verificam marcadores refletidos em erro, cancelamento, progress, console, placeholder de chat e stderr; erro de executor continua sem replay. Contrato: `failure-feedback-contract.md`; evidência em `docs/evidence/complete-agent-architecture/failure-feedback/validation.json`. Não atesta todos os prompts/histórico/argumentos/exports ou logs antigos; 2.6 e8.4 continuam abertas,17/55.

Verificações finais:1.724 testes TypeScript em158 arquivos,245 Rust e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),build e smoke Chromium/CDP/Qwen/ShowUI passaram. A troca nativa das17 operações foi repetida no SDK compilado atual, preservada em failure-feedback/native-contract-repeat.json. Planner/avaliadores/recibos de contrato são sintéticos; isto não é qualidade de provider real. Auditoria90 fontes/26 estágios,origens10/40/13;2.6 continua aberta.

## Experiências minimizadas e revalidadas — 2.6 parcial

`sanitized_experience` é compartilhada pelo save/get de episódios. Novas escritas não guardam source livre nem URL com userinfo/caminho/query/fragmento; leitura revalida linhas antigas e não aprende sucesso sem finish confirmado. Três testes SQLite reais provam bytes do novo arquivo/reabertura, source inválida/hint não web e filtragem sem migração de registros antigos. Os11 testes focados de memória e Clippy core passaram. Contrato:`experience-minimization-contract.md`; evidência:`docs/evidence/complete-agent-architecture/experience-minimization/validation.json`. Sem fechamento de2.6/7.2,17/55.

Verificações finais:1.724 testes TypeScript em158 arquivos,248 Rust e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build e smoke Chromium/CDP/Qwen/ShowUI passaram. O novo release preserva as17 operações na troca nativa repetida,em experience-minimization/native-contract-repeat.json. Planner/avaliadores/recibos sintéticos não atestam qualidade real. Auditoria92 fontes/27 estágios,origens10/40/13.

## Entradas privadas por referência — 2.6 parcial

`AgentPrivateInputs` extrai atribuições/credenciais reconhecíveis antes de intenção/chat, preserva o valor em memória privada e entrega ao executor apenas no escopo aprovado. Rust negocia `agent.private-input.v1` e mantém ask obrigatório sobre allow genérico, com deny prioritário. Observações, retornos e feedback redigem ecos; a view que recebeu entrada permanece bloqueada para imagens até descarte. `private-input-contract.md` descreve limites. O smoke Chromium/CDP/Rust real passou nos caminhos aprovado, negado e destino incompatível; planner/avaliações são sintéticos e o main completo não participa. Evidência em `docs/evidence/complete-agent-architecture/private-input/native-proof.json`. Sem fechamento de2.6/7.x ou promoção de origem.

Verificações finais do incremento:1.742 testes TypeScript em159 arquivos;249 Rust passaram e um opt-in ficou ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build,smoke Chromium/CDP/Qwen/ShowUI e smoke privado passaram. A troca das17 operações foi repetida no SDK compilado atual e preservada em private-input/native-contract-repeat.json. Planner/avaliadores externos permanecem sintéticos; auditoria99 fontes/28 estágios e classificação10/40/13,sem aceite geral.

## Redação privada entre tarefas — 2.6 parcial

O incremento anterior bloqueava imagens na view mas perdia valores para redação ao finalizar a tarefa. `private-surface-contract.md` documenta a correção e limites: até128 valores por view, destruição/revogação, ausência de herança de execução e associação anterior à preparação do chat. Quatro testes novos do componente e um do handler, além do smoke Chromium/CDP/Rust estendido, comprovam a fronteira. Prova nativa em `docs/evidence/complete-agent-architecture/private-surface/native-proof.json`: segunda tarefa lê recibo com campo/eco ainda privados, sem nova execução ou marcador nos canais inspecionados; planner/avaliações são sintéticos. Sem fechamento de2.6 ou promoção de origem.

Verificações finais:1.749 testes TypeScript em159 arquivos;249 Rust passaram e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),build e smokes Chromium/CDP/Qwen/ShowUI passaram. As duas variantes privadas, comum e contendo referência com prefixo/sufixo, passaram em Chromium/CDP/Rust com segunda tarefa e sem marcador nos canais inspecionados. As17 operações foram repetidas no SDK compilado atual, com resultado idêntico ao artefato preservado. Auditoria103 fontes/29 estágios;matriz124/63 e OpenSpec estrito passaram. O relatório do candidato está em private-surface/validation.json;2.6 e o restante da change continuam abertos.

## Consentimento de envio protegido e Enter efetivo — 2.6 parcial

`protected-form-transfer-contract.md` liga indicador tipado de redação atual ao fingerprint e à autorização Rust, sem allow genérico dispensar consentimento de formulário. SDK/runtime recusam capacidade ausente e preservam dados protegidos fora do recorte. Core/protocolo/serviço/SDK/runtime têm provas da flag e prioridades. O smoke Chromium/CDP/Rust recebe dois POSTs aprovados e nenhum nos casos negados (clique/Enter), com marcador privado conferido somente no receiver autorizado. A prova descobriu e corrigiu Enter que emitia keydown/keyup trusted sem keypress ou submissão; agora há sequência trusted completa e um envio. Duas variantes de valor, comum e contendo referência, passaram. Planner/avaliações permanecem sintéticos. Sem fechamento de2.6,5.x,9.x ou promoção de origem.

Verificações finais:1.753 testes TypeScript em159 arquivos;252 Rust passaram e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build e smoke Chromium/CDP/Qwen/ShowUI passaram. Duas variantes do smoke privado confirmaram os quatro casos de envio, com dois POSTs autorizados e zero negados por variante. As17 operações foram repetidas no SDK compilado atual. Auditoria111 fontes/30 estágios e matriz124/63 preservadas;OpenSpec estrito passou. Relatório em protected-form-transfer/validation.json;sem fechamento de2.6 ou promoção de origem.

## Clique com query privada na mesma origem — 2.6 parcial

`redacted-destination-contract.md` documenta Sensitive/Ask sobre allow para valor privado redigido em destino efetivo, com deny prioritário e guarda de capacidade antes de aprovação/despacho. O core cobre query/caminho/fragmento, marcadores literais/encoded e variantes de caixa; helper/runtime cobrem seleção do destino e serviço antigo. A prova Chromium/CDP/Rust recebe um GET com valor original somente após aprovação, mantém zero na negativa e sanitiza a observação da URL após navegação. Duas variantes de valor são usadas; planner/avaliadores são sintéticos. Sem fechamento de2.6 ou promoção de origem.

Verificações finais:1.755 testes TypeScript em159 arquivos;253 Rust passaram e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build e smoke Chromium/CDP/Qwen/ShowUI passaram. As duas variantes do smoke privado conferiram link negado/aprovado com zero/um GET, marcador original somente no receiver e observação sanitizada após navegação. Logs do smoke também não contêm o marcador literal ou percent-encoded. As17 operações foram repetidas no SDK compilado atual. Auditoria117 fontes/31 estágios e matriz124/63 preservadas;OpenSpec estrito passou. Relatório em redacted-destination/validation.json;sem fechamento de2.6 ou promoção de origem.

## Base dos contratos nativos — 8.1 parcial

Treze comandos fechados e vetores Rust/TS recusam campos de autoridade, paths arbitrários, URLs de share, tipos/limites inválidos e escopo divergente. O piso de export/copy/share exige sensitive/ask; validação não é concessão. PageToolsDispatcher consulta serviços atuais com perfil/partition/janela/lifecycle verificados, preservando executionReady:false e share ausente. O smoke Electron de registro real não altera clipboard/arquivo/zoom/texto/abas e mantém o bloqueio manual. `native-tool-contracts.md` delimita a prova: não há tarefa Rust admitindo essas propostas nem modelo/executor usando-as.8.1/8.2/2.6 permanecem abertas,17/55.

Verificações finais:1.771 testes TypeScript em160 arquivos;257 Rust passaram e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build e smoke Chromium/CDP/Qwen/ShowUI passaram. A descoberta de contratos usou Electron/WindowContextRegistry reais, sem diálogos, clipboard writes ou mutações; mapa de abas/escopo de tarefa são fixtures. Os13 vetores de wire e pisos de risco são compartilhados entre Rust e TS. As17 operações existentes foram repetidas no SDK compilado atual; não houve operação IPC nova nem execução de ferramenta por tarefa. Auditoria129 fontes/33 estágios e matriz124/63 preservadas. Relatório em native-tool-contracts/validation.json;8.1/8.2/2.6 abertas,17/55.

## Revisão de contratos na tarefa Rust — 8.1 parcial

`native-tool-review-contract.md` acrescenta agent_review_browser_tool negociado, a18ª operação com ACK. A janela opcional de início é imutável e encaminhada pela entrada chat/runtime quando negociada. O produtor usa tarefa/observação atuais, confere escopo e allowlist/abas afirmadas pelo host e aplica piso/deny; responde digest/política com execution_authorized:false. O SDK valida a resposta antes de promover contexto/eventos, sem guardar o comando bruto na expectativa e com cópias defensivas. A consulta não cria lease nem executa ferramenta.

Verificações finais:1.789 testes TypeScript em160 arquivos;259 Rust passaram e um opt-in ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build e smoke Chromium/CDP/Qwen/ShowUI passaram. As18 operações foram repetidas pelo SDK compilado/binário release. O smoke Electron/registro/Rust revisou12 ferramentas disponíveis mais zoom inteiro/find Unicode, recusou share/escopos/aba externos e preservou Planning/zero ações/zoom/texto/abas, zero diálogos/clipboard writes. O mapa de abas é fixture e a prova não usa planner real de ferramentas nem execução de efeitos nativos.

A primeira suíte completa teve apenas a falha esperada de freshness da auditoria; após as provas nativas, o snapshot anterior foi preservado e a auditoria renovada para131 fontes/34 estágios. A suíte completa repetida passou. Matriz124/63 e OpenSpec estrito preservados; relatório em native-tool-review/validation.json.8.1/8.2/2.6 permanecem abertas,17/55 e10/40/13. Próximo incremento deve conceder/consumir autorização atual e integrar planner/executor, mantendo as guardas de destino/dados/concorrência e prova de resultado; não repetir a consulta como entrega efetiva.

## Contrato nativo autorizado na fila única — 8.1 concluída

`native-tool-actions-contract.md` negocia o contexto do host em agent_next_action e valida a proposta native_tool contra tarefa/janela/observação/allowlist/abas atuais. Normalização/identidade impedem reinício de repetição por reordenar JSON. O mesmo pending_action/consentimento/orçamento/expectativa serve às propostas nativas; regras deny/allow/ask respeitam os pisos. Recibo v2 precisa repetir a ação exata, é consumido uma vez e não libera planejamento antes de avaliação de efeito. SDK distingue o histórico sanitizado do comando executável e rejeita propostas incompatíveis antes de promover ACK/eventos.

Passaram1.804 testes TypeScript em160 arquivos,263 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build, smoke Chromium/CDP/Qwen/ShowUI e repetição das18 operações. A prova nativa de13 comandos usou SDK compilado e binário release: janela errada recusada antes de inferência, pisos apesar de allow genérico, consentimento, recibo exato/v2, replay recusado e barreira de efeito preservada. O provider, manifestos e recibos são fixtures; nenhuma ferramenta/diálogo/clipboard/arquivo foi executado por esse harness. O smoke Electron repetido preserva descoberta real e ausência de mutações.

A revisão native-tool-authorization-closure-review.md fecha8.1. Progresso18/55,37 abertas; origens10/40/13 preservadas. O snapshot anterior foi preservado e a auditoria atualizada somente após a prova,134 fontes/36 estágios; matriz124/63 e OpenSpec estrito passam. Relatório em native-tool-actions/validation.json. A correção final de Clippy alterou somente construção de slice em testes; rebuild preservou o hash do mesmo binário já exercitado.8.2 mantém a ligação chat/runtime → serviços/efeito/entrega e revalidação no despacho;2.6 e todos os demais gates permanecem abertos, aceite not-attested.

## Despacho único e serviços nativos reais — 8.2 parcial

`native-tool-dispatch-contract.md` acrescenta agent_begin_native_tool,19ª operação com ACK. Rust vincula o despacho a pending_action/autoridade/escopo/digest atuais e consome a admissão uma vez; pedidos inválidos/cancelados em fila não a consomem. Recibo v2 depende do preflight. SDK valida o retorno antes de ACK/eventos, cancela abort/timeout e ignora ACK tardio. O matcher de permission_rules aceita os nomes nativos fechados allow/deny, preservando a recusa de Ask arbitrário de entrada.

O host resolve view/perfil/janela/partition/lifecycle reais e chama o corpo de serviço compartilhado, mantendo o bloqueio manual e sem sender forjado. Prova Electron/Rust/SDK real: zoom1.25/read/reset1, find/find_next com duas correspondências e IDs0/1, e stop enviado sem alegar efeito confirmado. Disputa de duas chamadas do mesmo zoom produz só uma alteração; replay/cancelamento/janela fechando/testemunho inválido não produzem novo efeito. Find_next não herda query de outra tarefa/sessão manual. Callback de atualidade tem prazo/interrupção; exceção de stop conserva incerteza e não reflete mensagem privada.

Passaram1.830 testes TypeScript em160 arquivos,263 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings,build completo mais recompilação SDK final, smoke Chromium/CDP/Qwen/ShowUI,13 contratos nativos com preflight/recibos sintéticos e troca nativa das19 operações. O smoke de serviços bloqueia/instrumenta clipboard, diálogo e export: zero chamadas. Seu mapa de abas/planner são fixtures; avaliações são uncertain e não há conclusão de objetivo nativo ou entrada real de chat. As três operações find reportam dispatched, sem transformar request em sucesso do efeito.

Somente após a prova, o snapshot anterior foi preservado e a auditoria renovada para138 fontes/38 estágios; matriz124/63 e OpenSpec estrito preservados. Relatório em native-tool-dispatch/validation.json.8.2/2.6 continuam abertas;18/55 e10/40/13 preservados. Próximo trabalho: resultado/observação nativa correlacionados e avaliação independente, chat/runtime/UI, abas/transição de escopo e ferramentas de arquivo/PDF/clipboard/share/destino/consentimento/entrega. Não refazer o preflight/serviços comprovados nem anunciar todos os contratos de8.1 como executor integrado.

## Readback nativo independente — 8.2 parcial

`native-tool-observation-contract.md` registra o pacote fechado de observação nativa, sua correlação com o despacho e o readback atual de zoom/find. A aceitação Rust/SDK ocorre antes de promover estado; confirmação de efeito e conclusão não podem usar apenas recibo ou texto de página. O smoke Electron cobre nove variantes, com planner/avaliador/registro de abas de fixture e testemunho isolado real, sem provar a entrada chat/runtime. Stop permanece não observável. Não promove tarefas nem origens:18/55 e10/40/13; aceite not-attested.

Retomar8.2 pela integração de descoberta/execução/readback na entrada real chat/runtime, avaliação tipada e UI, seguida por abas/escopo e arquivo/PDF/clipboard/share com fronteiras de2.6. Não repetir pacote, correlação ou getter/eventos como se faltassem; não tratar esta prova como aprendizado nativo7.2, journal7.3 ou aceitação de modelo real9.x.

## Entrada real de chat para busca/zoom — 8.2 parcial

`native-tool-chat-runtime-contract.md` liga descoberta, admissão única, execução compartilhada, observação posterior e avaliações de efeito/entrega ao caminho de produção chat/runtime. Evidência nativa é separada da página e revalidada depois do raciocínio. O harness Electron usa BrowserManager/AgentWorld reais com modelos e registro de abas de fixture: cinco entregas controladas, find→pending→find_next, recusa de confirmação de stop não observável,13 bloqueios manuais e busy liberado. Eventos emitidos não são prova de UI renderizada nem qualidade de modelo real.

A integração corrigiu reserva do orçamento de prompt nativo e continuação tardia de estabilização após deadline/disconnect;3.3/4.7 permanecem abertas para seus demais critérios. A tarefa8.2 continua com abas/escopo, exportação/clipboard/share, finalidade/destino/consentimento OS e entrega verificável; stop requer verificação/recuperação apropriadas.18/55,10/40/13 e aceite not-attested preservados. Não retomar a primeira integração chat/runtime como pendência inicial.

## Fechamento autorizado de outra aba — 8.2 parcial

`native-tab-close-contract.md` acrescenta a primeira mutação de abas pelo chat/runtime: fechar outro alvo elegível da mesma janela, com consentimento/fila Rust, entrada interna de uso único no serviço compartilhado e readback de destruição/remoção. A preparação guarda identidade/navegação do alvo antes de planejar; navegação/perfil/recriação invalidam concessões. Inventário completo é separado do allowlist de até oito alvos e da projeção limitada ao raciocínio; pixels da página não confirmam fechamento de UI nativa.

O smoke usa abas alvo criadas pelo serviço real, com modelo/consentimento/registro de origem de fixture. Aprovação fecha; negativa e contexto alterado preservam o alvo; replay contra ID recriado e opções JSON manuais não concedem efeito. Não há transferência de escopo, self-close, criação/ativação por tarefa, diálogo OS ou UI renderizada atestados. Retomar pelos critérios restantes de8.2/2.6, incluindo observação geral e recuperação, mantendo18/55 e10/40/13.

### Relatório final do fechamento de outra aba

O incremento foi conferido no candidato atual e registrado em `docs/evidence/complete-agent-architecture/native-tab-close/validation.json`:1.885 testes TypeScript em162 arquivos;273 Rust passaram e um opt-in permaneceu ignorado;typecheck,lint (zero erros/15 avisos anteriores),Clippy core/all-targets com-D warnings e build completo passaram. Foram repetidos o smoke Chromium/CDP/Qwen/ShowUI, as19 operações SDK, os13 contratos nativos com recibos sintéticos, os seis serviços de busca/zoom, nove variantes de readback e os seis casos da entrada chat de busca/zoom. O avaliador externo do smoke amplo é fixture.

O novo smoke de chat usa fechamento/lifecycle compartilhados reais: aprovação e atribuição incerta fecham o alvo e verificam a entrega separadamente; negativa preserva o alvo. Navegação/perfil alterados impedem despacho; replay contra ID recriado é recusado; seis tentativas manuais/JSON são bloqueadas. O efeito de atribuição incerta continua uncertain no ledger, sem repetição nem promoção para confirmed. A aba da tarefa permanece ativa. Modelos, consentimento e registro inicial da origem são fixtures; o título do alvo permanece na UI local, fora das requisições de modelo. Não há prova de UI renderizada, diálogo OS, modelo real ou pacote instalado neste incremento.

O snapshot anterior foi conferido contra o hash do relatório `native-tool-chat-runtime` e preservado sem alteração antes de renovar a auditoria:150 fontes/45 estágios. Matriz124/63 e OpenSpec estrito passam.8.2 permanece aberta para criação/ativação/transição de escopo e própria aba, observação geral/recuperação e arquivo/PDF/clipboard/share/destino/consentimento;2.6 e os demais critérios continuam nas tarefas respectivas.18/55,37 abertas e10/40/13 origens preservados;aceite not-attested. Relatórios anteriores não são reatribuídos às fontes novas.

## Transição de aba na mesma tarefa Rust/SDK — 8.2 parcial

`native-tab-transition-contract.md` acrescenta a20ª operação e capacidade agent.native-tab-transition.v1. A transição deriva da ativação efetivamente autorizada/admitida e do recibo operacional exato. Perfil/janela/revisão, geração/fingerprint, expectativa, action ID e digest são conferidos; destino ocupado e pedidos antecipados/adulterados são recusados. A mesma tarefa mantém objetivo, histórico, orçamento e proveniência do ledger. Referências DOM antigas são invalidadas; a aba antiga não fornece a nova observação.

Nova observação de destino e avaliação de efeito continuam obrigatórias. Um readback unavailable depois do vínculo preserva incerteza, sem confirmar entrega ou permitir avanço dependente. O produtor mantém a atribuição anterior no ledger e só a correlaciona ao destino com a autoridade da ação exata. ACK perdido pode recuperar o recibo canônico idêntico antes da próxima observação sem repetir efeito físico ou concessão; pacote alterado não renova transferência. No SDK, resposta/ACK/contexto concorrente são conferidos antes de promover metadados/eventos; respostas expiradas não restauram escopo. Registros transitórios são liberados em término/cancelamento/reinício.

Passaram1.897 testes TypeScript em162 arquivos,275 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos preexistentes),Clippy core/all-targets com-D warnings e build completo. O round-trip percorreu20 operações no SDK compilado/binário release, incluindo transição → observação do destino → efeito → conclusão com inventário/recibos sintéticos. Não houve ativação física nesse harness. Repetidos o fechamento compartilhado pelo chat, os seis casos de busca/zoom pelo chat,13 contratos nativos de autorização e o smoke Chromium/CDP/Qwen/ShowUI; avaliadores externos são fixtures.

O snapshot anterior corresponde ao hash do relatório native-tab-close e foi preservado sem alteração antes de renovar a auditoria:151 fontes/47 estágios. Matriz124/63 e OpenSpec estrito passam. Relatório em `docs/evidence/complete-agent-architecture/native-tab-transition/validation.json`. A descoberta de execução continua sem tab_activate: faltam serviço físico/CDP, callbacks chat/atividade/cancelamento, entradas privadas e UI; criação/self-close, observação/recuperação geral e arquivos/PDF/clipboard/share permanecem em8.2.18/55,37 abertas,10/40/13 origens e aceite not-attested preservados. Relatórios anteriores mantêm fontes e escopo próprios.

## Serviço físico de ativação e referências privadas por aba — 8.2/2.6 parciais

`native-tab-activation-host-contract.md` acrescenta activateTabForTask sobre switchToTab, com recibo exato de uso único, origem ativa, proprietário/perfil/partição/lifecycle, testemunho anterior ao planejamento e revalidação depois da admissão. O dispatcher lê o inventário real da ativação registrada; só a autoridade Rust existente transfere a tarefa, exigindo nova observação/avaliação. Navegação pública posterior ao efeito usa documento atual; navegação/perfil alterados antes do efeito e cancelamento não executam ativação.

Entradas privadas preservam perfil/aba/origem por referência. Uma referência antiga não libera seu valor no destino, mesmo com a mesma origem web; novo fornecimento explícito cria referência própria. Rebinding troca a assinatura de destruição da superfície, mantém redação anterior e limita valores herdados a256. Exceder o teto preserva a assinatura atual. Destruição antiga não revoga o destino; destruir o destino revoga. A redação herdada de outra tarefa também permanece e não concede autoridade.

Passaram1.904 testes TypeScript em162 arquivos,275 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos anteriores),build completo e troca nativa das20 operações. O novo componente Electron/CDP/Rust cobre11 casos: três ativações reais, incluindo flag pinned de fixture e documento público novo após ativação, e oito negativas/cancelamentos antes ou depois da admissão. Há seis admissões, três delas barradas antes do efeito. Replay físico após voltar à origem é recusado. A nova prova de referência privada é host-only, sem digitar valores no componente.

Os dois smokes privados (normal e sintaxe reservada) foram repetidos com digitação/formulário/link reais e modelos/avaliações de fixture. Também passaram os fluxos de fechamento de outra aba e os seis casos de busca/zoom pela entrada de produção chat. O novo serviço de ativação continua opt-in interno: planejamento do chat ainda não o oferece, pois faltam callbacks de escopo runtime/chat/atividade/cancelamento, binding privado, CDP/readback e UI integrados. O smoke não atesta esse fluxo completo, painel renderizado, modelo real, diálogo OS ou pacote instalado.

Snapshot anterior conferido contra native-tab-transition/validation.json e preservado sem alteração; auditoria152 fontes/50 estágios, matriz124/63 e OpenSpec estrito passam. Relatório em `docs/evidence/complete-agent-architecture/native-tab-activation-host/validation.json`.18/55 tarefas,37 abertas,10/40/13 origens e aceite not-attested mantidos. Não refazer os serviços/contratos comprovados como trabalho inicial; continuar sua ligação ao caminho de produção e os demais critérios de8.2/2.6 e7/9/10.

## Ativação e transferência pela entrada de produção — 8.2/2.6/3.3 parciais

`native-tab-activation-chat-contract.md` registra a ligação de descoberta negociada, preparação privada anterior ao efeito, ativação compartilhada, resultado operacional único, inventário independente, transição Rust da mesma tarefa, callbacks de conversa/atividade/cancelamento e nova observação CDP/readback no destino antes das avaliações. Timeout exato de metadados permite recuperar o mesmo recibo sem replay físico. Eventos/respostas CDP antigos não limpam a nova sessão; timeout de fechamento tolera view já liberada sem inventar remoção.

A redação é preparada no destino antes do efeito e não concede autoridade às referências antigas. Valores conhecidos observados no destino protegem tarefas seguintes; saturação bloqueia observação em vez de esquecer o valor. Testes cobrem limites, preservação da marca/token de sanitização e corridas de propriedade de CDP.

Passaram1.915 testes TypeScript em162 arquivos,275 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos preexistentes),build completo e round-trip20-op. O novo smoke pelo chat/runtime real usa ambas as abas criadas pelos serviços de produção: oito variantes, sete ativações, cinco entregas controladas, uma negativa e duas interrupções pós-efeito sem replay. Inclui fechar a origem depois de mover a tarefa ao destino, conversa existente preservada, eco privado redigido no modelo/tarefa seguinte e18 bloqueios manuais. Planejador, avaliadores, consentimento e flag pinned são fixtures; o fechamento da origem é de outra aba, não self-close.

Repetidos os dois smokes privados, fechamento de outra aba, busca/zoom pelo chat, componente de ativação11-casos e Chromium/CDP/Qwen/ShowUI. O snapshot anterior confere com o hash de native-tab-activation-host/validation.json e foi preservado antes da renovação: auditoria156 fontes/55 estágios, matriz124/63 e OpenSpec estrito passam. Evidência em `docs/evidence/complete-agent-architecture/native-tab-activation-chat/validation.json`, sem alterar relatórios anteriores.

Nenhum item consolidado ou origem é promovido:18/55,37 abertas,10/40/13 e aceite not-attested. Continuar8.2 por criação/self-close, observação geral/recuperação e arquivo/PDF/clipboard/share com destinos/consentimento/entrega comprovados;2.6 e3.3 permanecem abertas para o restante. UI renderizada, modelo real, journal e pacote instalado/assinado nos três alvos continuam sem aceite por este incremento.

## Autoridade de criação na mesma tarefa — 8.2 parcial

`native-tab-creation-authority-contract.md` acrescenta agent.native-tab-creation.v1 e o estado fechado tab_creation: inventários completos anterior/posterior, exatamente um ID novo ativo, sem títulos/URLs. A mesma20ª operação de transição deriva o destino somente da criação autorizada/admitida com recibo operacional. Preserva tarefa/ledger/orçamento, rejeita destino ocupado, exige nova observação e avaliação e vincula o testemunho canônico para ACK/efeito. Ativação de aba existente não passa como criação; pacote alterado após commit não confirma entrega. SDK confere capacidade/comando/digest/ACK antes de promover escopo e limita o resumo ao raciocínio.

O teste de serviço percorre autorização → admissão → recibo → transferência → observação → efeito → conclusão para ambas as ferramentas. O primeiro round-trip revelou a guarda protocolar ainda restrita a tabs; ela foi corrigida com regressão de entrada/observação. O round-trip final do SDK compilado/binário release passou pelas20 operações, com sete chamadas de planejador e criação sintética, sem criar aba real. URL nova sem base no objetivo continua recusada; o fixture válido declara o destino explicitamente no objetivo.

Passaram1.937 testes TypeScript em162 arquivos,277 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos preexistentes),Clippy core/all-targets com-D warnings e build completo. Repetidas no candidato final as provas físicas de ativação pelo chat (oito variantes), componente de ativação (11 casos), fechamento de outra aba e busca/zoom. Modelos/avaliadores/consentimento são fixtures e esses efeitos não comprovam criação física.

Relatório em `docs/evidence/complete-agent-architecture/native-tab-creation-authority/validation.json`. Snapshot anterior conferido contra native-tab-activation-chat/validation.json e preservado; auditoria156 fontes/58 estágios, matriz124/63 e OpenSpec estrito passam. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested. Retomar8.2 pelo serviço físico de criação e privacidade anterior à navegação, inventários reais, descoberta/callbacks chat/CDP/readback e falhas sem replay; criação ainda não é oferecida pelo chat. Self-close, observação/recuperação geral, OS/arquivo/PDF/clipboard/share e todos os demais critérios mantêm seus proprietários. Relatórios anteriores não são reatribuídos ao novo candidato.

## Criação física pela entrada de produção — 8.2/2.6 parciais

`native-tab-creation-chat-contract.md` completa o caminho chat/runtime → descoberta negociada → admissão Rust → createTabForTask compartilhado → inventário independente → transferência da mesma tarefa → observação/readback CDP → efeito/entrega. O serviço cria em branco, prepara redação privada com prazo/cancelamento, revalida origem/inventário/view e só então navega/ativa. Saturação, repetição, contexto obsoleto, URL privada/redigida ou referência executável não concedem nova navegação. O limite de descoberta não recusa uma criação própria que ocupou a última vaga.

O novo smoke Electron usa os serviços e o chat reais com planejador/avaliadores/consentimento de fixture. Dez variantes: aprovação, negativa, falha de preparação, cancelamento antes da navegação, destino alterado, view substituída com o mesmo ID, navegação posterior, perda de CDP, cancelamento após transferência e fechamento da origem. Três entregas controladas; quatro interrupções antes da URL solicitada sem requisição HTTP; duas interrupções após transferência; uma negativa sem criar. A substituição/mudança é fixture explícita, não inferência do modelo. O receiver confere proteção privada antes de servir eco sintético; prompts/tarefa seguinte não o expõem. Replay não cria outra aba. Fechar a origem depois da transferência continua sendo fechamento de outra aba.

Passaram1.939 testes TypeScript em162 arquivos,277 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos preexistentes),build completo e round-trip20-op. Repetidas as provas de ativação pelo chat/componente, fechamento, busca/zoom e os dois smokes privados. A revisão React dos rótulos de criação/destino não introduz hooks/listeners/dependências; não é prova de UI renderizada.

Relatório próprio em `docs/evidence/complete-agent-architecture/native-tab-creation-chat/validation.json`. O snapshot anterior confere com native-tab-creation-authority/validation.json e foi preservado antes da renovação:157 fontes/62 estágios; matriz124/63 e OpenSpec estrito passam. Nenhuma tarefa/origem é promovida:18/55,37 abertas,10/40/13 e aceite not-attested. Retomar8.2 por self-close, observação/recuperação geral e OS/arquivo/PDF/clipboard/share;2.6 conserva demais fronteiras. Não repetir criação/ativação inicial como ausente; não atribuir qualidade de modelo, checkpoint ou pacote instalado/assinado à prova de integração.

## Transferência de autoridade anterior ao self-close — 8.2 parcial

`native-tab-self-close-authority-contract.md` acrescenta agent.native-tab-self-close.v1 sem aumentar20 operações. tab_close_handover exige origem presente e sobrevivente ativa distinta; a mesma ação tab_close da origem deve estar autorizada/admitida, ainda em Executing e sem resultado. O Rust move apenas o vínculo, mantendo ação pendente, orçamento, expectativa e ledger da origem. Pacote alterado ou fase incompatível não renova a transferência; ACK perdido pode recuperar o mesmo compromisso antes do resultado sem replay.

O estado tab_self_close é uma observação posterior distinta e pode constatar origem presente/ausente. Só a sobrevivente vinculada ativa com origem ausente sustenta confirmação; preparar a troca não confirma fechamento. Testes de serviço cobrem fechamento sintético e recusa, corrupções, destino ocupado, ação/budget preservados, ledger original e rejeição de efeito/entrega falsos quando a origem continua presente. O protocolo aceita a nova família sem afrouxar o inventário genérico de ativação; SDK confere capacidade/comando/digest/resposta/ACK antes de promover escopo, com cópias defensivas e resposta perdida/tardia.

Passaram1.960 testes TypeScript em162 arquivos,280 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos preexistentes),Clippy core/all-targets com-D warnings e build completo. O round-trip SDK compilado/binário release percorreu20 operações, oito chamadas de planejador e transferência self-close antes do resultado, seguida por observação/efeito/conclusão com inventários sintéticos. Nenhuma aba real foi fechada por esse novo caminho. Repetidas separadamente criação pelo chat (dez variantes), ativação pelo chat/componente, fechamento de outra aba e busca/zoom; modelos/consentimento são fixtures.

Relatório em `docs/evidence/complete-agent-architecture/native-tab-self-close-authority/validation.json`. Snapshot anterior confere com native-tab-creation-chat/validation.json e foi preservado; auditoria157 fontes/65 estágios, matriz124/63 e OpenSpec estrito passam. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested. Retomar self-close pelo sobrevivente físico anterior ao consentimento, privacidade/ativação/ACK/callbacks/chat/CDP antes da destruição, concessão interna/readback e falhas sem replay; completar também última aba conforme política existente com término/retomada observáveis. Descoberta ainda não oferece a própria aba para tab_close. OS/arquivo/PDF/clipboard/share, observação/recuperação geral, journal, modelos reais e distribuição conservam seus critérios.

## Self-close físico com sobrevivente pela entrada de produção — 8.2/2.6/7.1 parciais

`native-tab-self-close-chat-contract.md` liga a própria aba à descoberta opt-in somente com sobrevivente elegível e testemunhos anteriores ao planejamento. Consentimento local identifica origem → sobrevivente; mudança de destino invalida a concessão. O serviço compartilhado prepara redação, ativa a sobrevivente e exige transferência Rust/SDK, callbacks de conversa/atividade/cancelamento e CDP antes de conceder o fechamento da origem. A ação única mantém orçamento/ledger; readback confere a view original e inventário atual. ClosingContents é conservado quando Electron libera o getter durante close().

A conferência de orientação durante handover foi corrigida para impedir fechar e reconciliar a mensagem na mesma tarefa após o resultado incerto, em vez de consumi-la silenciosamente. O novo smoke exercita chat/runtime, coordenador CDP e serviços reais em nove variantes: aprovação, negativa, destino navegado após consentimento, sobrevivente pinned, retry de metadados, CDP indisponível, dois momentos de cancelamento e orientação antes de fechar. Três variantes destroem a origem sob uma ação e duas avaliações; nas seis restantes ela permanece. A tarefa transferida conserva conversa/redação e busy é liberado. O caso de destino alterado suspende sem execução; aceite do IPC é distinguido da conclusão estruturada. A orientação produz evento de reconciliação e não fecha a origem.

Planejador/avaliadores/consentimento e flag pinned são fixtures. O timeout de metadados é injetado antes do pedido, não representa perda real de ACK físico. Segredos são sintéticos e semeados pelo host, sem digitação nesse harness. Passaram1.963 testes TypeScript em162 arquivos,280 Rust e um opt-in ignorado,typecheck,lint (zero erros/15 avisos preexistentes),build completo e round-trip20-op. Repetidas criação pelo chat, ativação pelo chat/componente, fechamento de outra aba, busca/zoom e os dois smokes privados.

Relatório em `docs/evidence/complete-agent-architecture/native-tab-self-close-chat/validation.json`. Snapshot anterior conferido contra native-tab-self-close-authority/validation.json e preservado antes de renovar auditoria158 fontes/70 estágios; matriz124/63 e OpenSpec estrito passam. Sem promoção:18/55,37 abertas,10/40/13 e aceite not-attested. Retomar8.2 pela última aba conforme política existente com término/retomada observáveis, escolha OS real de beforeunload, observação/recuperação geral e arquivo/PDF/clipboard/share;2.6/7.1 mantêm demais critérios. UI renderizada, modelos reais, journal e distribuição não são atestados. Não repetir self-close inicial com sobrevivente como ausente nem reatribuir relatórios antigos ao novo candidato.

## Última aba com política new-tab — 8.2/2.6/7.1 parciais

`native-last-tab-replacement-contract.md` acrescenta descoberta opt-in da última aba e consequência fixa de sua política: criar a substituta interna, preparar privacidade antes de navegar, transferir a mesma tarefa antes de destruir a origem e verificar view/inventário depois. Uma corrida de loadURL concorrente foi corrigida aguardando o carregamento inicial em branco com prazo/cancelamento; o retorno do carregamento não substitui contexto e URL atuais. Recibo é consumido antes de criar, e efeito parcial permanece incerto sem limpeza/replay automáticos. Close-window não usa esse caminho nem tem sua preferência alterada.

O smoke novo percorre entrada real chat/runtime, serviços compartilhados, página interna real, CDP e Rust. Oito variantes: aprovação, negativa, preparação falha, cancelamento antes da navegação, duas mudanças de política e duas falhas após transferência. Apenas aprovação destrói a origem, com uma admissão e duas avaliações; nos sete demais casos a origem permanece. Replay após limpeza é recusado e16 tentativas de fechamento manual/permit JSON são bloqueadas. Planejador/avaliadores/consentimento são fixtures; valores privados são semeados pelo host e o eco é fixture DOM. NewTabData IPC e UI renderizada não são atestados.

Passaram1.963 testes TypeScript/162 arquivos,280 Rust e um opt-in ignorado, typecheck, lint (zero erros/15 avisos preexistentes), build completo e round-trip20 operações. Regredidos self-close com sobrevivente, criação/ativação pelo chat, ativação em componente, outro fechamento, busca/zoom e os dois smokes privados. Snapshot anterior foi preservado e confere com o relatório selado de native-tab-self-close-chat; auditoria renovada após prova para159 fontes/73 estágios. Matriz124/63 e OpenSpec estrito permanecem válidos. Relatório: `docs/evidence/complete-agent-architecture/native-last-tab-replacement/validation.json`.

Sem promoção de tarefa/origem:18/55,37 abertas,10/40/13 e aceite not-attested. Próximo trabalho de8.2: close-window com término/shutdown observáveis e sem perder resultado/sidecar, beforeunload OS real, observação/recuperação geral e arquivo/PDF/clipboard/share.7.3–7.5 continuam com journal/retomada;2.6/7.1 mantêm critérios completos. Inferência real, UI e distribuição têm gates próprios, sem dispensa por esta prova.

## Drenagem de tarefas antes do shutdown — 8.2/7.1/4.7 parciais

`agent-shutdown-drain-contract.md` liga a entrada real do chat a uma barreira anterior ao unload dos modelos e ao stop do sidecar em shutdown(). Registro precede hooks de startup e o finally libera o lease inclusive em falha de startup/cleanup. Drenagem solicita cancelamento, recusa novas mensagens/orientação durante toda desmontagem e aguarda a limpeza; timeout de5s recusa teardown e permite tratamento/retry pelo coordenador existente. Nenhum dado da tarefa é retido pela barreira.

Testes cobrem ordem, prazo, retry, callback de cancelamento falho, erro de teardown e entrada real do chat pendente/startup falho. O smoke Electron/Rust acrescenta uma nona variante de última aba: shutdown durante preparação cancela e mantém origem/substituta sem navegação, transferência ou falso sucesso; callback de teardown só ocorre após busy=false. O callback é controlado: não atesta app.quit nem shutdown completo do app instalado. Modelos/consentimento continuam fixtures.

A base atual cancela tarefas comuns; ainda não protege uma reconciliação terminal de close-window. Retomar8.2 por observação nativa sem documento inventado, resultado terminal Rust correlacionado, proteção limitada antes de encerrar o sidecar e recibo sanitizado aplicável ao perfil. Não liberar close-window ao planejamento por esta base. Journal/retomada7.3–7.5, beforeunload OS real, UI/modelos reais e distribuição permanecem com critérios próprios. Sem promoção:18/55,37 abertas,10/40/13 e aceite not-attested. Relatório próprio: docs/evidence/complete-agent-architecture/agent-shutdown-drain/validation.json; auditoria162 fontes/76 estágios após prova, com snapshot anterior preservado contra native-last-tab-replacement/validation.json.

Validação final deste incremento:1.970 testes TypeScript/163 arquivos,280 Rust/1 opt-in ignorado,53 testes direcionados incluídos na suíte completa, typecheck, build e lint sem erros/15 avisos preexistentes. Passaram nove variantes nativas da última aba e nove regressões de self-close com sobrevivente. As guardas adicionais recusam inferência/fallback após classificação/prontidão canceladas e descartam resposta tardia. OpenSpec estrito, matriz124/63, auditoria162/76 e diff-check passam. O callback de desmontagem nativo é controlado; close-window real, shutdown completo instalado e o restante do desenho permanecem sem aceite.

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


## Modo de armazenamento na criação da tarefa — 7.3–7.5 parciais

`agent-task-storage-scope-contract.md` liga modo explícito e imutável ao agent_start/Rust/SDK, com seleção confiável da partição no chat e recusa de downgrade privado no runtime. Só tarefa normal explícita abre L2 persistente; privada/omitida não leem nem gravam episódios/checkpoints normais, conforme testes Rust e probe SDK/binário/SQLite com leitor Python independente. Projeção preserva modo; payload antigo sem modo permanece em memória.

São provas de admissão/L2/destino, sem hooks automáticos, restore admitido pelo produto, lifecycle/retenção/exclusão completos ou limpeza de dados legados. Memória privada por tarefa não comprova aprendizado entre tarefas privadas. Main físico false;18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados. Revisão de proposal/design/tasks segue pendente.


## Minimizador operacional do registro privado vivo — 7.3–7.5 parciais

`live-checkpoint-minimizer-contract.md` entrega callback síncrono vinculado à tarefa/perfil/aba, consultando dados privados atuais, orientação posterior e redação herdada. Revogação/transferência/destruição invalidam o vínculo antigo; selagem terminal conserva só minimização até revogação/clear. Informação removida permanece explícita, sem referência/valor substituto inventado.

Probe com AgentPrivateInputs/SDK/Rust/SQLite reais e leitor Python independente prova ausência dos valores conhecidos/referências e veto de commit após revogação do registro. Guarda/alvo físicos são fixtures; nenhum hook automático do produto ou reserva durável geral é alegado. Retomar pela integração conjunta da reserva de despacho, captura nas transições e guarda física; restore/lifecycle/retenção/exclusão e demais gates continuam abertos.18/55,37 abertas,124/63,10/40/13 e aceite not-attested preservados; revisão de planejamento não aplicada.


## Reserva durável de despacho no checkpoint — 7.3–7.5 parciais

`durable-dispatch-reservation-contract.md` estende agent_checkpoint com finalidade vinculada à ação autorizada. Prepare não escreve/promove; commit grava e relê DispatchReserved antes do marcador vivo. ACK/SDK vinculam ação/geração/finalidade, inclusive após ACK de operação sem ação. Retry exato só repete metadados; nova preparação da ação reservada é recusada. Estado reconstruído continua suspenso e sem autoridade.

Probe SDK/Rust/SQLite com leitura Python comprova estágio/ID/digest, contadores, falha de escrita, retry de metadados, privado e persistência do registro normal após restart, sem executar browser ou restaurar tarefa. Planejador/permissão/guarda física são fixtures. Retomar por hooks automáticos completos no runtime/chat e lifecycle/restore, conservando todos os critérios. Main físico false;18/55,37 abertas,124/63,10/40/13 e aceite not-attested; revisão de planejamento não aplicada.


## Captura automática instalada no main/chat/runtime — 7.3–7.5 parciais

`automatic-operational-capture-contract.md` liga fachada de mutações, minimizador vivo, guarda física do host, reserva antes do executor e captura após operação/efeito/entrega, com nova validação de destino após aguardar escrita. Main habilita o caminho interno e recusa backend incompatível. Transferências atualizam posse/registro antes de capturar; lease selada permite somente metadados terminais. Mudança de imageBlocked sozinha não é alteração DOM; token HMAC e gates de imagem permanecem.

Erro bloqueia novos passos e suspende o core sem reset de orçamento, com gate de recuperação fechado. Snapshot de emergência preserva números/ledger atuais e objetivo sanitizado da mesma revisão; textos desconhecidos são redigidos. Falha desse write deixa estado de sessão sem afirmar durabilidade. Cancelamento explícito encerra só registros sanitizados existentes. Retomada rejeitada não cancela tarefa alheia nem descarta o checkpoint suspenso conhecido.

Smokes com Chromium/CDP/Rust/SQLite provam página, transições de abas, quatro casos terminais e cinco fronteiras de falha com CAS externo/sem replay/falso sucesso. Modelos/guardas lógicas de página/consentimento/sink são fixtures conforme relatório; terminais usam o handler/guardas de registro reais. Faltam recuperação admitida/UI/observação nova, retenção/exclusão/revogação/drenagem/lifecycle privado e reserva do orçamento de planejamento em voo, além dos demais gates.18/55,37 abertas,124/63,10/40/13, main físico false e aceite not-attested mantidos. Planejamento pendente permanece separado.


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
