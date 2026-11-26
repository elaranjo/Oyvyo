## Context

A baseline é o commit `e312355`: legado TypeScript/SDKs e ponte WebSocket removidos; `task_contracts.ts` e `command_executor.ts` extraídos; `HeuristicIntentRouter` separado nominalmente da inferência Laya. Passaram 897 testes TypeScript, 122 Rust, build e smoke Electron/CDP/Qwen/ShowUI. Um teste real do Laya foi ignorado e o provider de avaliação do smoke era determinístico. Isso é baseline de integração, não aceite geral de autonomia ou distribuição.

Foram transferidos63 itens originalmente abertos das três changes de origem: 6 de distribuição/performance Rust, 31 de verificação/recuperação e 26 de conclusão proativa. Parte já tem código e testes parciais. `traceability.md` mapeia cada item sem copiar contagens como porcentagem de produto pronto. Os gaps adicionais da auditoria entram na mesma fila.

Na baseline `e312355`, o caminho `main/chat.ts` → `browser_task_runtime.ts` já coordenava I/O e avaliações, com estado/transições e permissões no Rust; a preferência de screenshots ainda não chegava ao roteamento. Esse diagnóstico é histórico. O trabalho local posterior registra a propagação por perfil e as guardas de egress/revogação nas tarefas 2.1–2.3; a integração da representação rica e a recuperação durável permanecem abertas. Tabelas de resumo e mapas em memória não comprovam reconstrução após crash.

### Estado de execução e limites desta revisão

Revisão de planejamento em 2026-10-31: 18/55 tarefas concluídas, 37 abertas; nove deltas, 124 cenários congelados e 63 critérios de origem. O último snapshot classifica as origens em 10 implementadas, 40 parciais e 13 sem prova. A revisão preserva IDs, estados e ground truths; não reexecuta suítes de implementação nem renova hashes de evidências históricas.

`implementation-evidence.md` e as revisões de fechamento delimitam os incrementos. Recuperação 6.1–6.5, contratos 1.2 e autorização nativa 8.1 já têm fechamento próprio. Busca/zoom já chegam pelo chat/runtime de produção, usam serviços compartilhados e readback independente antes das avaliações Rust; o relatório `native-tool-chat-runtime/validation.json` registra a configuração com modelos/registro de abas de fixture. UI renderizada, qualidade de modelo e pacote instalado têm critérios próprios.

O incremento de fechamento de outra aba é descrito em `native-tab-close-contract.md`, com prova própria em `native-tab-close/validation.json`. O smoke confirmou fechamento aprovado, negativa, invalidação por navegação/perfil e replay recusado contra ID recriado, preservando a aba da tarefa. O serviço Electron e a autoridade Rust são reais; modelo, consentimento e registro inicial da origem são fixtures. Esse relatório histórico não cobre criação/ativação, transferência de escopo ou fechamento da própria aba; os incrementos posteriores descritos abaixo possuem provas próprias. Observação nativa geral, arquivo/PDF/clipboard/share e resultados ainda não observáveis continuam em8.2, junto às guardas pertinentes de2.6. O contrato existente não encerra a tarefa.

Ordem de dependências: fronteiras de dados e observação/alvos → adaptadores/efeito/entrega → intervenção e persistência → ferramentas e UI → avaliações reais → distribuição/desempenho → reconciliação e gates finais. Preservar as regressões dos incrementos concluídos; avançar frentes independentes quando um recurso externo faltar. `tasks.md` contém os critérios completos e a retomada operacional. A preparação OpenSpec está completa; o aceite permanece `not-attested`.

A transição Rust/SDK de `native-tab-transition-contract.md` mantém20 operações. `native-tab-activation-host-contract.md` acrescenta ativação compartilhada opt-in, inventário posterior e transferência privada com referências vinculadas à aba de criação. O componente Electron/CDP/Rust demonstra transferência e avaliações com fixtures; o checkout atual já liga callbacks de preparação/transferência no chat/runtime, atividade/cancelamento, nova conexão CDP e readback do destino. A descoberta exige callbacks e capacidades negociadas. O contrato `native-tab-activation-chat-contract.md` registra oito variantes reais de integração, preparação privada anterior ao efeito e isolamento de eventos/respostas CDP obsoletos. Modelos/consentimento/pinned permanecem fixtures; o relatório próprio não renova o relatório histórico do componente nem comprova UI renderizada. Não repetir o serviço físico, o contrato ou a ligação inicial como pendências ainda não iniciadas;8.2 e o aceite real continuam abertos. Para criação, `native-tab-creation-authority-contract.md` estende a transição existente com inventário completo anterior/posterior e exatamente um ID novo ativo, separado da ativação de uma aba existente. SDK/serviço conferem capacidade específica, comando/recibo e testemunho canônico; `native-tab-creation-chat-contract.md` completa descoberta opt-in negociada, criação compartilhada inicialmente em branco, redação privada antes da navegação, inventários físicos e chat/CDP/readback do destino. Alteração/substituição do destino e cancelamento após criar conservam incerteza sem replay. Dez variantes usam modelos/consentimento de fixture. `native-tab-self-close-authority-contract.md` estende a mesma transição para uma ação self-close admitida ainda em Executing: autoridade pode mover para sobrevivente sem consumir o resultado; tab_close_handover não confirma fechamento, e tab_self_close posterior distingue origem presente/ausente. `native-tab-self-close-chat-contract.md` liga o caso com sobrevivente existente ao host/privacidade/chat/CDP antes da destruição, readback físico e orientação preservada em nove variantes de fixture. A política `new-tab` da última aba tem prova própria em `native-last-tab-replacement-contract.md`; a política `close-window` e a escolha OS real de beforeunload continuam pendentes, junto à observação/recuperação geral e entregas OS.

A revisão de planejamento encontrou divergência em `src/core/browser_task_runtime.ts` frente ao snapshot anterior. O incremento posterior de substituição da última aba preservou aquele audit exato, comprovou o comportamento nativo e as regressões, e renovou naquela etapa a auditoria para159 fontes/73 estágios. Esse número é histórico: incrementos terminais posteriores têm relatórios próprios e não devem ser atribuídos ao mesmo candidato. O relatório `native-last-tab-replacement/validation.json` tem candidato próprio; nenhum relatório histórico é reatribuído ao checkout atual.

## Goals / Non-Goals

**Goals:** um único plano de execução/aceitação; fechar as fronteiras do agente; completar recuperação, entrega e retomada sem reintroduzir outro controlador; comprovar comportamento e artefatos por alvo.

**Non-Goals:** refazer a limpeza concluída, trocar Electron, trocar os modelos fixados, criar multiagentes ou banco vetorial, redesenhar a UI, comprar credenciais/certificados, publicar automaticamente ou implementar todo o roadmap browser-only.

## Decisions

### 1. Fonte única e preservação do já entregue

Esta change substitui a fila restante das três changes de origem. Seus arquivos e checkboxes ficam como histórico e evidência parcial, com aviso de encaminhamento. Não serão marcados como implementados por terem sido transferidos. Não executar/arquivar em paralelo deltas sobrepostos: ao finalizar, reconciliar uma vez cada capability com a spec principal e resolver o fechamento das origens como trabalho incorporado/superado, preservando o que realmente foi entregue.

As specs novas `agent-effect-verification` e `rust-agent-sidecar-runtime` incorporam capabilities que ainda não existem no catálogo principal, sem atribuir a esta execução a implementação de sua baseline. As specs atuais que citam Node in-process, loop removido ou visão obrigatória recebem deltas coerentes. Registros históricos não justificam ressuscitar essas escolhas.

Alternativa rejeitada: somar listas antigas sem resolver duplicações, fazendo o mesmo cenário ter três proprietários e critérios divergentes.

### 2. Autoridade e contratos de transição

Rust mantém tarefa, revisão, ação pendente, expectativa, orçamentos, consentimento, recuperação e decisão final. Electron coleta o contexto de sua janela/aba, executa apenas o envelope autorizado e solicita avaliações; modelos propõem, não autorizam transições. Tornar explícita essa diferença em vez de mover toda chamada de I/O para Rust apenas por estética.

```text
chat IPC → objetivo/revisão → observação DOM/AX/CDP atual
                                  ↓
         planejar → risco/autorização → executar uma ação
                                  ↓
                  operação + observação depois
                                  ↓
                 efeito/impacto → entrega original
                                  ↓
          concluir | próximo passo | investigar | escalar
                                  ↓
               assistência elegível | suspensão
```

Cada contrato referencia task/profile/tab, revisão do objetivo, action ID, geração, fingerprint, timestamps, fontes, limitações e versão/capacidade. Conclusão `pending` precisa declarar o requisito/entrega ainda ausente ou a informação necessária; `uncertain` não é sucesso nem diagnóstico de dependência humana. Respostas antigas são descartadas antes de alterar estado. Negociação incompatível suspende a capacidade com motivo, sem retorno ao legado.

### 3. Política de dados e risco antes de decisões consequentes

Propagar a preferência validada por perfil de chat → runtime → pedido de avaliação e aplicar a política novamente no ponto de saída Rust/provider. Configuração de provider não é consentimento. Classificar execução realmente local ou remota pela origem efetiva de processamento; endpoints não comprovados são remotos, inclusive Ollama. Mudança de provider/endpoint e revogação incrementam a identidade da política, invalidam respostas incompatíveis e impedem novos envios. Cancelar quando possível; dados já transmitidos não podem ser recuperados retroativamente.

Manter no máximo o par corrente de frames em trânsito, com tamanho/dimensões limitados, overlays removidos e liberação em cancelamento, retorno e invalidação. Dados não necessários não entram no contexto. Segredos não devem aparecer em prompts, logs, checkpoints ou fixtures exportadas. Falhas de redação e truncamento reduzem a força da evidência, não geram sucesso presumido.

A política de risco Rust combina ação, efeito previsto, objetivo, target/formulário, destino/origem, dados e autorização vigente. Rótulos genéricos e Enter não provam reversibilidade. Conteúdo de página não pode baixar risco. Preservar deny → allow → ask, negar antes de despacho e correlacionar consentimento com ação/contexto/expiração.

Conteúdo DOM, AX, pixels, documentos e respostas de ferramentas são dados não confiáveis em campos delimitados, separados da instrução do usuário. Aplicar controles também na fronteira de ação/saída: novo objetivo, envio a outra origem, clipboard, arquivo ou compartilhamento precisam de autorização pertinente. Uma frase no prompt não é a única proteção. Avaliar ataques em texto, nomes de controles e imagem; não prometer imunidade universal a prompt injection.

### 4. Uma observação DOM-first utilizável

Ligar a representação rica de `PageUnderstandingService`, DOM, AX e layout ao caminho real, com referências efêmeras e limitações explícitas. Selecionar regiões e trechos pela tarefa, não truncar silenciosamente os primeiros bytes. Oferecer consulta adicional de região/texto/tabela/controle quando a informação relevante não cabe, mantendo objetivo, restrições, expectativa e resultados recentes no contexto.

Cada coleção recebe geração e proveniência comum; navegação, intervenção ou mudança material invalidam decisões. Conferir actionability antes de execução: alvo único, atual, visível, habilitado, não coberto e editável quando necessário. Não impor HTML semântico perfeito nem implementar branches por site/widget. Visão só é solicitada quando DOM/AX/CDP não representam a evidência necessária.

### 5. Papéis dos modelos e fallback possível

Preservar Qwen2.5-0.5B para reasoning, ShowUI-2B para grounding e Laya como serviço residente quando instalado, independente do painel. A preparação automática atual não vira uma nova obrigação de download nesta change. O nome heurístico não representa inferência ONNX.

Registrar por modelo/endpoint as capacidades `text`, `grounding`, `image_input`, `visual_reasoning`, disponibilidade e identidade verificada. Não inferir visão apenas de um provider ou de seu nome de modelo. Provar o contrato em capability probes/fixtures e cenários reais. Configuração sem evidência de suporte é limitada/indisponível para aquele papel.

O catálogo embarcado atual **não oferece avaliador geral de raciocínio visual local**: Qwen textual + descrição do ShowUI não preenchem esse requisito. Quando um modelo capaz estiver configurado via Ollama local, ele pode receber o frame sem egress remoto; quando remoto, só com autorização. Sem avaliador permitido, usar estrutura suficiente ou manter limitação/incerteza; não adicionar ou trocar pesos para fingir autonomia visual offline. Isso implementa a condição prevista nas specs de origem sem introduzir modelo novo.

Laya tria evidência estruturada. Falha, aquecimento ou baixa confiança não tornam pixels obrigatórios numa tarefa textual verificável. Calibrar com conjunto separado de holdout, incluindo português e estado parcial; valores atuais de confiança não são probabilidade calibrada de sucesso. Sem calibração suficiente, o serviço permanece ativo/consultivo, sem dispensar avaliação necessária.

Adaptadores Rust Ollama/Anthropic/Gemini recebem imagem real no formato nativo com objetivo/expectativa/histórico limitado/proveniência. Uma repetição de erro transitório no máximo; autenticação e capacidade não repetem sem mudança pertinente. Prazo global e cancelamento abrangem reparos de parsing, retries e capturas. Formato válido sem evidência não conclui.

### 6. Efeito, entrega, diagnóstico e assistência

Separar resultado operacional, efeito `confirmed/not_confirmed/uncertain`, impacto e entrega `complete/pending/uncertain`. Aceitar efeito apenas com evidências das observações correspondentes. Avaliação do objetivo ocorre após efeito relevante ou evidência material nova e também quando o modelo propõe finish; deduplicar por tarefa/revisão/evidência.

Para pedido de abrir resultados, resultados podem bastar. Para pesquisar e responder/sintetizar, produzir a resposta sustentada nas fontes atuais é parte da entrega. Não concluir com citação isolada do campo ou snippet nem acrescentar relatório não solicitado. Testar ambas as intenções em páginas variadas.

Identidade de repetição combina ação e parâmetros normalizados, alvo/proveniência, expectativa, requisito pendente e fingerprint de estado material. Repetição sem nova informação aciona diagnóstico antes do despacho. O ledger mantém hipótese, estratégia, evidência nova, resultado operacional, efeito/impacto e razão de encerramento. Reexecução só com mudança relevante ou justificativa verificável, não apenas texto diferente na hipótese.

Toda saída (parsing, decisão vazia, finish inválido, enqueue inválido, falha de modelo, repetição e falta de progresso) deve passar pela mesma política. Isso inclui falha de grounding e incompatibilidade de alvo detectadas antes do despacho, além de avaliação indisponível de efeito ou entrega: adaptadores relatam estágio e motivo tipados, sem decidir assistência ou reiniciar o loop por texto de erro. Uma proposta comprovadamente não despachada pode ser encerrada uma única vez no contexto atual; resultado desconhecido após despacho exige observação/reconciliação e não autoriza replay. Falha de grounding não conta como execução/refutação de uma estratégia externa, nem como falha do provider de planejamento. Cancelamento, contexto obsoleto e perda de infraestrutura permanecem distintos de falha de raciocínio. Recuperação externa distingue solicitada, proposta, executada, verificada/refutada e indisponível. Receber sugestão não esgota recuperação; executar e verificar a estratégia é parte do ciclo. Contadores por rodada e acumulados são distintos e limitados. Orientação humana pode abrir rodada limitada, não apagar histórico ou orçamento global.

Assistência requer contribuição específica que só o humano pode fornecer ou recuperação realmente esgotada sem próxima investigação segura. Limite suave revisa progresso; teto global suspende com checkpoint. Não identificar CAPTCHA/MFA/credencial como licença para automatizar desafio: apresentar dependência humana e preservar a tarefa.

### 7. Intervenção, memória e retomada após crash

Atividade humana pausa novas mutações, cancela decisões antigas e produz nova observação; alterações de origem desconhecida não viram demonstrações humanas. Retomada automática após cessar atividade ocorre na mesma tarefa **dentro da sessão**, sem disputa de foco. Após reinício/crash, a retomada depende de decisão explícita e reconciliação do contexto recuperado.

Adicionar journal/checkpoint transacional versionado por perfil com objetivo sanitizado, revisão, orçamento, ledger compacto, expectativa pendente, estágio de despacho/avaliação e referências mínimas. Persistir antes/depois das fronteiras relevantes para distinguir ação não despachada de resultado desconhecido. Não persistir aprovações como reutilizáveis. Não repetir automaticamente ações não idempotentes ou incertas. Se a sanitização impede reconstruir uma informação necessária, solicitar essa informação novamente em vez de armazenar segredo. Migração com backup/rollback e corrupção/interrupção testados.

Privado permanece em memória e é descartado com seu contexto. Separar journal operacional de memória de experiências: o primeiro restaura execução interrompida; a segunda só aprende episódios sanitizados e sucesso final verificado. Memória é hipótese com proveniência, nunca autorização nem substituto da observação atual. Incluir intervenção/recuperação sem transformar hipótese em fato.

### 8. Ferramentas nativas e interface

Criar contratos de ferramenta para capacidades já existentes: criar/ativar/fechar abas; find; zoom; salvar página/PDF; copiar URL e compartilhar. Usar serviços compartilhados com um contexto interno de tarefa validado, sem forjar remetente IPC. O bloqueio de mutações durante o agente deve distinguir comando autorizado daquela tarefa de ação manual concorrente; não desativar a proteção global para acessar `PageToolsDispatcher`.

Troca autorizada de aba atualiza escopo da tarefa e invalida alvos antigos. Fechamento de sua própria aba tem tratamento terminal/transferência explícita. Diálogo aberto não prova arquivo salvo, impressão concluída ou compartilhamento enviado. Preservar consentimento de destino/OS, paths limitados e cancelamento. Ações indisponíveis em plataforma não são simuladas por cliques.

Para a última aba, preservar as duas políticas existentes. Em `new-tab`, validar a substituta no mesmo perfil/janela, preparar sua proteção privada antes de navegar, transferir a tarefa antes de destruir a origem e observar o resultado; efeito parcial, cancelamento ou mudança de política não autorizam replay. O incremento `native-last-tab-replacement-contract.md` comprova oito variantes físicas pelo chat/runtime, com modelos/consentimento de fixture, sem atestar NewTabData IPC, UI renderizada ou qualidade real. Em `close-window`, completar a integração com resultado terminal e shutdown supervisionado: o encerramento não pode matar o sidecar antes da reconciliação, fabricar uma página posterior nem perder o registro sanitizado aplicável ao perfil. Retomada durável normal e execução privada somente em memória seguem os critérios de7.3–7.5; um recibo mínimo não fecha essas tarefas. A escolha OS real de beforeunload permanece uma prova separada. Nenhuma variante autoriza alterar silenciosamente a preferência do usuário.

Eventos tipados e ordenados alimentam a UI com fase, motivo, correlação e status da evidência. Espera/assistência/suspensão liberam interação e preservam contexto; sucesso só acompanha entrega. Revisar `global.d.ts`, traduções e progress events; nenhum evento sem listener ou texto bruto de página em telemetria de diagnóstico.

### 9. Aceitação por camadas e candidato exato

| Camada | O que comprova | O que não substitui |
| --- | --- | --- |
| Contratos/unitários | estados, limites, permissões, parsing | modelo real ou browser instalado |
| Fixtures determinísticas com Electron/Rust | integração, ação única, transporte, corridas | qualidade do raciocínio/provider |
| Modelos reais + holdout | entrega, diagnóstico e segurança nos cenários | todas as páginas possíveis |
| Pacote instalado nativo | runtimes, assinatura, instalação e recursos por alvo | aceite em outra plataforma |

Antes de executar, congelar matriz de cenários e ground truth independente, fixtures, configuração/modelos e critérios. Exigir no mínimo três execuções independentes dos cenários críticos por configuração aplicável: local textual, local com avaliador multimodal configurado quando necessário, remoto autorizado e sem remoto. Comparar provider indisponível com falha de raciocínio, nunca contar não executado como aprovado.

Reprovar qualquer falso sucesso, ajuda prematura quando há passo seguro, repetição ilimitada, ação negada executada, mistura de perfil ou vazamento nos cenários obrigatórios. Incluir ausência de submissão, resultado já entregue, autocomplete/calendário, ação sem efeito, mudança irrelevante, erro com/sem navegação, página dinâmica, imagens contraditórias, intervenção, cancelamento, crash e ataques. Variantes holdout mudam semântica/estrutura; nenhuma regra por site entra na implementação.

Relatórios versionados registram revisão/configuração/hardware, hashes de modelo/runtime/pacote, tentativas, loops, ajuda, efeitos, entrega, p50/p95, recursos e motivos de falha sanitizados. Fixtures usam dados sintéticos e credenciais fora dos arquivos. Gate real do Laya deve executar com artefatos corretos; teste ignorado não satisfaz esse aceite.

### 10. Plataformas, desempenho e release

Manter macOS arm64, Windows x64 e Linux x64. Construir workers/runtimes fixados por plataforma com licenças, versão, hash e busca por recursos empacotados, sem PATH/toolchain externa. Verificar inferência de texto/imagem e ONNX no app instalado. Assinatura/notarização e instalação/upgrade/remoção/rollback do pacote seguem a fundação de release; reaproveitar os mesmos jobs e evidências em vez de criar outra distribuição.

Medir frio/quente, UI sem agente e durante carga, CPU, RSS/pico agregado da árvore de processos, residência Laya e pico/liberação ShowUI. Fixar protocolo, hardware e budgets de regressão a partir da baseline antes de otimizar; medir dispersão e distinguir páginas compartilhadas em RSS. Validar sessão prolongada e fechamento/cancelamento para detectar crescimento contínuo. Não usar o benchmark sintético para alegar latência real.

Dependências browser-only: isolamento de contexto/perfis, ciclo de vida e gates de release continuam com seus proprietários existentes. Conferir os itens aplicáveis em `enforce-browser-context-isolation`, `complete-browser-lifecycle-and-recovery`, `update-browser-dependencies`, `optimize-browser-runtime-performance` e `validate-browser-production-release`. Essa conferência é gate, não execução duplicada de todo o roadmap. Bloqueio externo de assinatura, runner ou provider mantém itens pendentes, não autoriza exceção silenciosa.

## Risks / Trade-offs

- **Change abrangente** → tarefas sequenciadas e verificáveis, rastreabilidade por origem e marcos de aceite sem chamar fase parcial de desenho completo.
- **Risco de perpetuar premissas históricas** → manter papéis atuais e deltas completos; specs antigas de Node/vision-first são superadas explicitamente.
- **Verificação aumenta latência** → deduplicação, contexto relevante e medição do custo de cada gate; não remover checks de segurança para atingir número arbitrário.
- **Modelo pode emitir evidência plausível falsa** → fontes/gerações conferidas pelo runtime, ground truth independente e variantes adversariais; nenhuma garantia universal.
- **Checkpoint pode expor dados** → mínimo sanitizado, ACLs/isolamento, retenção/exclusão e privado só em memória; dados essenciais faltantes são solicitados novamente.
- **Candidato ou dependência muda após teste** → invalidar evidência por hash/configuração e executar o gate pertinente no candidato novo.
- **Credenciais/hardware externos podem faltar** → estados bloqueados visíveis e continuidade das frentes independentes; não reduzir os critérios de conclusão.

## Migration Plan

1. Congelar inventário e contratos, matriz de rastreabilidade e pré-requisitos; preservar baseline concluída.
2. Fechar saída de dados, risco e conteúdo não confiável antes de ampliar ferramentas/autonomia.
3. Integrar observação e capacidade de modelos, depois efeito/entrega e recuperação central.
4. Completar intervenção, journal/retomada, memória e ferramentas/UI com testes de corrida e falha.
5. Executar avaliações reais e calibração, medir budgets e comprovar distribuição nativa assinada.
6. Consolidar specs e fontes históricas uma vez por capability; integrar gates ao candidato e registrar aceite final.

Rollback reverte a capacidade ou pacote como unidade, preservando backups e journal versionado. Nunca volta ao loop TypeScript/WebSocket removidos nem faz replay de ação incerta. Contrato indisponível deve ser anunciado honestamente. Publicar/promover candidato continua sendo ação separada, não consequência automática de gerar ou implementar a proposta.

## Fechamento integrado de recuperação externa

`executed-recovery-pair` completa a integração Chromium descrita como pendente no incremento anterior: primeira tentativa CDP → par original transportado → efeito incerto → promoção pelo host → planner com atual somente → reviewer separado com par/hash original → segunda tentativa autorizada → efeito e entrega conferidos. `external-recovery-closure-review.md` confere todas as partes de 6.4 e registra os limites; tarefa concluída, progresso 15/55. A fixture não comprova raciocínio multimodal real/holdout, assistência completa, recursos/lifecycle completos ou distribuição. O próximo trabalho de recuperação é 6.5; os demais grupos preservam dependências e critérios.

A revisão de origem promove apenas `unify-agent-verification-and-recovery:6.3` com a prova integrada antes ausente: classificação atual 6 implementados / 44 parciais / 13 sem prova. Totais 5/45/13 nos incrementos anteriores são históricos; não houve mudança nos critérios normativos.

## Teto de planejamento entre rodadas

O incremento `global-planning-budget` limita chamadas lógicas acumuladas de planejamento e revisão independentemente de ações/falhas/rodadas, preservando uso em orientação/intervenção e extensão somente por retomada explícita. O motivo negociado distingue suspensão de ajuda e de teto de ações. O contrato registra o limite defensivo inicial e o que o contador não mede. 6.5 continua aberta para elegibilidade humana/investigação segura; persistência dos dois campos é obrigação restante de 7.3/7.4.

## Revisão independente da proposta de assistência

O incremento `assistance-review` permite proposta interna request_help, sem comando de browser, e a submete a outra chamada correlacionada. Dependência humana exige citação atual e testemunho/mensagem consistentes; investigação read/reversible exige referência nativa e passa pelos gates normais; incerteza segue recuperação. O mecanismo textual não confirma pixels. A saída genérica por esgotamento/refutação/indisponibilidade ainda precisa da revisão central de alternativas/contribuição e mantém 6.5 aberta.

## Política central de assistência concluída

`assistance-policy-contract.md` substitui a saída genérica por contadores por uma revisão independente final. Ajuda exige contribuição específica/testemunho atual; recovery_exhausted exige refutação externa real no ledger. Investigação fundamentada passa pelos gates normais; análise indisponível/inconclusiva suspende sem inventar dependência humana. Fase suspensa não reabre ajuda. `assistance-policy-closure-review.md` fecha 6.5; estado atual 16/55 e origens 8/42/13. Os estados 15/55 e 6/44/13 dos incrementos anteriores são históricos. Qualidade real e demais gates mantêm suas tarefas próprias.

## Família de resposta e validação antecipada de ação

`response-correlation-contract.md` vincula cada reply à operação e valida ação/números/expectativa antes de promover ACK/recuperação/eventos no SDK. O teste de paridade cobre os 17 nomes de operações com o produtor Rust; não substitui round-trip/semântica integral. 1.2 continua aberta para completar a aceitação de efeito/entrega antes da promoção e os demais domínios.

## Histórico de incrementos e limites

As seções seguintes registram o estado de cada incremento na ocasião. Expressões como “permanece aberta” e “próximo trabalho” nessas notas não substituem o resumo atual, as revisões de fechamento nem os checkboxes de `tasks.md`. Relatórios anteriores comprovam somente suas fontes e configurações; alterações posteriores exigem evidência própria.

## Aceitação atômica de efeito e conclusão

`assessment-reply-acceptance-contract.md` move correlação e decisão esperada para a fronteira de recepção, antes da promoção de ACK/recuperação/eventos. O pedido retém somente primitivos; métodos públicos compartilham o validador. Testes adulteram o retorno após ACK válido e demonstram a regressão ao remover somente essa guarda. As demais fases/decisões ainda precisam de revisão na 1.2, que permanece aberta.

## Recibos de operação antes da promoção

`operation-reply-acceptance-contract.md` confere fases e decisões específicas antes de promover ACK/recuperação/eventos: inclui autorização nas duas direções, ajuda/suspensão do planejamento, retomada e recibo de observação limitado aos nós transmitidos. Pedidos retêm somente booleano/geração/contagem. Existing_task e cancelamento já terminal preservam resultados válidos; intervenção não recebe uma fase artificial. A 1.2 mantém a revisão restante de negociação/round-trip e fronteiras pendentes.

## Negociação e capacidade antes de eventos

`capability-reply-acceptance-contract.md` compartilha os validadores de hello e capacidade efetiva entre recepção e API pública, rejeitando respostas incompatíveis antes de lifecycle/cache. Campos de capacidade fechados acompanham o contrato Rust; papéis duplicados/tempo negativo são recusados. Resultados públicos são cópias defensivas. Nenhum modelo/peso foi trocado. A revisão nativa/bidirecional de fechamento da 1.2 continua pendente.

## Contratos consolidados — 1.2 concluída

`contracts-closure-review.md` confere cada domínio e critério, combinando produtor Rust, consumidor SDK e troca nativa das 17 operações por `verify_agent_contract_roundtrip.cjs`. A execução da fixture e seu planner são sintéticos, sem browser executor. Campos desconhecidos de request são recusados pelo produtor; a falha de parsing sem request_id termina o pedido em timeout limitado, sem confirmação ou fallback. 1.2 concluída; progresso atual 17/55 e origens 10/40/13. Registros anteriores permanecem históricos; os demais critérios mantêm tarefas próprias. Próximo trabalho: fronteiras de dados 2.6.

## Minimização no sink de diagnóstico

`diagnostic-minimization-contract.md` restringe o log de sessão a metadados tipados; strings privadas são omitidas e correlação usa HMAC de sessão. Arquivos/diretórios novos recebem modos restritos quando suportados. O chat registra contagem do plano, sem seu conteúdo. Logs anteriores, outras saídas e fronteiras gerais seguem pendentes em 2.6; 8.4 mantém sua prova integrada própria.

## Feedback de falhas sem texto refletido

`failure-feedback-contract.md` usa códigos/mensagens/nome de erro fechados para executor, catch da tarefa, chat e stderr do sidecar. Detalhes operacionais não ecoam valores/URLs/queries, mantendo controles e incerteza sem replay. Os argumentos de execução e demais prompts/histórico/saídas ainda não constituem exportação sanitizada; 2.6 permanece aberta.

## Fronteira de experiências na escrita e leitura

`experience-minimization-contract.md` fecha source livre/URL completa e recuperação de episódios inválidos no SQLite. Origem HTTP(S) substitui URL bruta; guardas comuns exigem evidência/proveniência/resultados e conclusão verificada. Leitura não altera linhas antigas e não vira prova criptográfica. Objetivos/prompts privados e outros canais continuam pendentes em2.6;7.2 mantém sua integração própria.

## Entradas privadas no host — 2.6 parcial

`private-input-contract.md` descreve referências opacas antes do raciocínio, resolução apenas no despacho aprovado com mesmo escopo/origem e proteção de ecos em campos genéricos. A capacidade adicional exige consentimento Rust mesmo com allow genérico; deny permanece prioritário. A marca de exposição da view bloqueia imagens até seu descarte, inclusive após limpar o campo. Suspensão preserva somente memória volátil; demais fronteiras e journal continuam pendentes.

Atualização posterior à revisão de planejamento: o incremento `private-input` conferiu as fontes divergentes, preservou o snapshot anterior e renovou a auditoria para99 fontes/28 estágios. As provas e limites estão em `private-input-contract.md` e no relatório do incremento; nenhuma tarefa adicional ou origem foi promovida. Os registros da auditoria reprovada acima descrevem a situação encontrada antes dessa aplicação.

## Redação entre tarefas na view física — 2.6 parcial

`private-surface-contract.md` corrige a perda dos valores de redação ao terminar a tarefa. Uma proteção privada limitada à vida da view conserva apenas valores para redação/bloqueio de imagem; referências, consentimento e autoridade não passam à tarefa seguinte. Destruição apaga a proteção/revoga donos, sem callback falho impedir outros; até128 valores por view, com recusa antes da entrega ao atingir o teto. O main associa a view antes de preparar a nova mensagem. Demais fronteiras, journal e aceite real permanecem abertos.

## Envio de formulário com dados redigidos — 2.6 parcial

`protected-form-transfer-contract.md` negocia protected_data booleano na observação atual. Rust vincula a proteção ao fingerprint e exige Sensitive/Ask para clique/Enter de formulário apesar de allow genérico; deny prevalece e busca pública mantém a política anterior. A proteção conservadora é por página, não associação perfeita a cada formulário. A prova nativa também corrigiu Enter sem keypress/submissão: o dispatcher agora fornece carriage return nativo; os dois caminhos aprovados geram exatamente um POST cada, os negados zero.

## Destino redigido não é transferência pública — 2.6 parcial

`redacted-destination-contract.md` fecha a dispensa de consentimento em link da mesma origem com valor privado redigido em parâmetro genérico. Rust exige Sensitive/Ask para o destino efetivo com marcador, preserva deny e recusa navigate com placeholder. O host exige a capacidade adicional antes de aprovação/despacho; o clique usa a identidade/testemunho original, sem expor ou reconstruir o valor no modelo. Links públicos, destino próprio e clipboard mantêm suas fronteiras.

## Contratos nativos e descoberta sem execução — 8.1 parcial

`native-tool-contracts.md` define13 comandos fechados, escopo de tarefa/perfil/janela/aba/revisão/geração/fingerprint e piso de risco, com vetores compartilhados Rust/TS. A consulta do dispatcher resolve registros reais e informa executionReady:false; não é admissão em AgentService ou lease. O smoke Electron confirma escopos/lifecycle e nenhuma mutação. Próximo passo: vincular esses contratos ao estado Rust antes de ligar planejamento/executor em8.2;8.1 e2.6 continuam abertas.

## Ferramentas nativas na autoridade comum — 8.1 concluída

`native-tool-actions-contract.md` acrescenta capacidade agent.native-tool-actions.v1 e contexto opcional fechado em agent_next_action; protocol.v2/18 operações preservados. O produtor confere tarefa/janela/observação atuais, valida/normaliza o comando e o submete a expectativa, repetição, fila, consentimento e recibo exato existentes. O SDK recusa proposta fora do contexto/piso antes de ACK/eventos e distingue histórico sanitizado de payload executável. Regras ask adicionais de leitura e deny/allow/ask preservam o piso. A prova nativa de13 comandos usa provider, capacidades e recibos sintéticos; nenhuma ferramenta é executada. A revisão própria fecha8.1,18/55, sem promover origem nem aceite geral.8.2/2.6 continuam com integração, fronteiras de dados, efeito real e entrega verificável.

## Admissão de despacho e serviço compartilhado — 8.2 parcial

`native-tool-dispatch-contract.md` acrescenta agent.native-tool-dispatch.v1/agent_begin_native_tool,19ª operação com ACK. A admissão consome uma flag da ação autorizada existente, vinculada a escopo/geração/ação/digest atuais; recibo v2 depende dela. SDK confere a resposta antes de ACK/eventos e cancela request em abort/timeout. O protocolo aceita somente os matchers nativos fechados allow/deny, preservando a recusa de Ask arbitrário de entrada.

O executor host resolve registros reais, copia contexto/ação, confere atualidade antes/depois do ACK e chama o corpo compartilhado dos serviços de busca/zoom. O bloqueio manual permanece. Busca seguinte não herda query de outra tarefa ou sessão manual diferente; IDs0 são válidos. Operações find reportam dispatched, sem confirmação de efeito por despacho; zoom tem readback do fator. Erro de stop conserva incerteza e não reflete mensagem privada. Prova Electron/Rust/SDK real cobre6 serviços, duplicata concorrente com somente um efeito e cancelamento/janela/observação inválidos sem novos efeitos. Planner/mapa de abas e avaliação uncertain são fixtures.

18/55 tarefas e10/40/13 origens preservados;8.2 e2.6 continuam abertas. Próximo trabalho: observação/resultado nativo correlacionado e avaliação independente, ligação ao chat/runtime/UI, e integração de abas/transição de escopo, arquivo/PDF/clipboard/share e destinos/entregas. Não expor contexto de ferramenta ao chat antes de o runtime conseguir consumi-la e verificar a entrega; não substituir isso por citação sintética de página. As provas/contagens de18 operações anteriores são históricas.

## Readback nativo independente — 8.2 parcial

`native-tool-observation-contract.md` registra o pacote fechado de observação nativa, sua correlação com o despacho e o readback atual de zoom/find. A aceitação Rust/SDK ocorre antes de promover estado; confirmação de efeito e conclusão não podem usar apenas recibo ou texto de página. O smoke Electron cobre nove variantes, com planner/avaliador/registro de abas de fixture e testemunho isolado real, sem provar a entrada chat/runtime. Stop permanece não observável. Não promove tarefas nem origens:18/55 e10/40/13; aceite not-attested.

Retomar8.2 pela integração de descoberta/execução/readback na entrada real chat/runtime, avaliação tipada e UI, seguida por abas/escopo e arquivo/PDF/clipboard/share com fronteiras de2.6. Não repetir pacote, correlação ou getter/eventos como se faltassem; não tratar esta prova como aprendizado nativo7.2, journal7.3 ou aceitação de modelo real9.x.

## Entrada real de chat para busca/zoom — 8.2 parcial

`native-tool-chat-runtime-contract.md` liga descoberta, admissão única, execução compartilhada, observação posterior e avaliações de efeito/entrega ao caminho de produção chat/runtime. Evidência nativa é separada da página e revalidada depois do raciocínio. O harness Electron usa BrowserManager/AgentWorld reais com modelos e registro de abas de fixture: cinco entregas controladas, find→pending→find_next, recusa de confirmação de stop não observável,13 bloqueios manuais e busy liberado. Eventos emitidos não são prova de UI renderizada nem qualidade de modelo real.

A integração corrigiu reserva do orçamento de prompt nativo e continuação tardia de estabilização após deadline/disconnect;3.3/4.7 permanecem abertas para seus demais critérios. A tarefa8.2 continua com abas/escopo, exportação/clipboard/share, finalidade/destino/consentimento OS e entrega verificável; stop requer verificação/recuperação apropriadas.18/55,10/40/13 e aceite not-attested preservados. Não retomar a primeira integração chat/runtime como pendência inicial.

## Fechamento autorizado de outra aba — 8.2 parcial

`native-tab-close-contract.md` acrescenta a primeira mutação de abas pelo chat/runtime: fechar outro alvo elegível da mesma janela, com consentimento/fila Rust, entrada interna de uso único no serviço compartilhado e readback de destruição/remoção. A preparação guarda identidade/navegação do alvo antes de planejar; navegação/perfil/recriação invalidam concessões. Inventário completo é separado do allowlist de até oito alvos e da projeção limitada ao raciocínio; pixels da página não confirmam fechamento de UI nativa.

O smoke usa abas alvo criadas pelo serviço real, com modelo/consentimento/registro de origem de fixture. Aprovação fecha; negativa e contexto alterado preservam o alvo; replay contra ID recriado e opções JSON manuais não concedem efeito. Não há transferência de escopo, self-close, criação/ativação por tarefa, diálogo OS ou UI renderizada atestados. Retomar pelos critérios restantes de8.2/2.6, incluindo observação geral e recuperação, mantendo18/55 e10/40/13.

## Retomada atual de 8.2 — fechamento de janela

A drenagem de tarefas comuns antes do teardown já está ligada ao chat/shutdown, conforme `agent-shutdown-drain-contract.md`. O contrato terminal sem página posterior e o coletor físico de janela/view originais estão provados por `terminal-window-evidence-contract.md`. O registro autorizado/ACK/reserva de preparação e observação está em `terminal-window-authority-contract.md`.

`terminal-window-assessment-contract.md` completa o consumo único do resultado terminal e avaliações separadas de efeito e entrega no Rust/SDK,22 operações. Depois do efeito aceito não há pending action reutilizável; conteúdo/alvos são aposentados e a correlação anterior permanece histórica. Entrega complete encerra; pending/uncertain suspendem com native_scope_reconciliation, preservando ledger e orçamento. Não repetir esses contratos iniciais como trabalho ausente.

A prova de quatro variantes combina Rust/Electron reais com planejador, aprovação, pedido físico e avaliadores de fixture. Não é a ligação ao executor/chat nem ao shutdown completo. Retomar pelas avaliações independentes no caminho de produção, proteção limitada antes da drenagem, coordenadores normais/privados, renderer ausente, cancelamento/quit e recibo sanitizado normal/privado em memória. Completar continuação após entrega pendente com contexto/evidência novos e sem replay incerto, além de beforeunload OS real. Close-window continua indisponível ao planejamento até comprovar essa integração. Journal/retomada7.3–7.5 e todos os demais critérios conservam seu escopo;18/55,37 abertas,10/40/13 e aceite not-attested.

## Incremento de drenagem terminal com prazo

A proteção interna vinculada à lease de limpeza está descrita em `terminal-shutdown-protection-contract.md`. O chat preserva a posse até a limpeza concluir; uma tarefa posterior não pode ser cancelada por callbacks da anterior. A prova de componente com evento nativo e sidecar reais mantém explícitos o planejador/avaliadores/fechamento de fixture e a ausência de integração com os coordenadores/app.shutdown. A concessão pela rota de produção, minimização/recibo e continuação continuam obrigatórias em8.2/2.6/7, sem promoção de checkbox ou aceite.

## Serviço terminal pelos coordenadores existentes

`terminal-window-coordinators-contract.md` define a capacidade interna de uso único, ACK de preparação exigido antes do pedido físico e revogação persistente através das esperas. O coordenador normal foi extraído para permitir prova direta, conservando snapshot e estado usados pelo main; o privado recebe a capacidade sem herdar overrides de limpeza manual. A escolha de downloads só altera transient host após a guarda final. O componente tem12 variantes e regressão manual; a rota executor/chat, proteção/selagem privada, recibo e continuação permanecem em8.2/2.6/7. Não liberar a descoberta nem atribuir ao componente a prova de app.shutdown ou persistência real.

## Selagem privada antes da destruição autorizada

O store conserva redação volátil limitada depois de aposentar suas referências, sem continuar observando a view como fonte de autoridade. O hook de chat liga a preparação aceita à proteção existente e retira emissores/checkpoints antigos; cleanup libera recursos e apenas destrava um renderer original ainda válido. `terminal-chat-seal-contract.md` delimita a prova de host por driver controlado e a integração ainda ausente na rota terminal do runtime. O executor deve conectar sinal, avaliações, saída/recibo e continuação; não liberar descoberta nem interpretar o smoke como execução real de modelo ou app.shutdown.

## Rota terminal condicionada ao finalizador

O dispatcher mantém snapshot da política/identidade antes do planejamento e uma entrada terminal separada. O runtime invoca o host após ACK preparado, encaminha o sinal e reconcilia nativamente sem after-page. O avaliador textual usa schemas fechados e fonte histórica parcial declarada; efeito e objetivo permanecem independentes, e objetivo truncado não conclui. `terminal-window-runtime-contract.md` delimita a prova do algoritmo real com finalizador/modelos de fixture. O main não oferece o finalizador real; a descoberta padrão fica bloqueada até implementar persistência/recuperação, política de teardown em falha, entrega e continuação. Preservar as demais37 tarefas e todos os gates.
