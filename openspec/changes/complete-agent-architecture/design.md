## Context

### Ordem de entrega orientada ao uso

A primeira versão inclui conversa, leitura da aba e ações simples. Entregar fatias completas na ordem: (1) entender intenção e responder a conversas; (2) observar e descrever a página, com resposta sustentada e indicação de conteúdo parcial; (3) realizar uma ação simples autorizada, verificando o efeito; (4) integrar pesquisa no Google, seleção da fonte pertinente, acesso à fonte e resumo fundamentado na página acessada. A implementação começa pela primeira fatia e testa cada uma pelo chat e navegador antes de avançar.

A interpretação identifica entrega pretendida, necessidade de contexto e possíveis ações; pedidos mistos preservam todas as etapas. A incerteza leva a esclarecimento ou resposta limitada. Conversa não acessa a página sem necessidade; leitura não promove dados da página a instruções nem executa ações desnecessárias. Ações preservam validação de escopo, risco, autorização e cancelamento. Uma leitura responde apenas com evidência acessível e não afirma leitura integral quando houver truncamento, conteúdo indisponível ou acesso bloqueado.

O fluxo Google é um cenário de referência, sem seletores ou regras exclusivas do site no núcleo: escolher o resultado conforme a pergunta, abrir a fonte, observar conteúdo efetivo, resumir e informar a fonte; snippet não substitui leitura. Em bloqueio, login, fonte insuficiente ou ausência de resultados, informar a limitação e não inventar sucesso. Usar fixtures sintéticas e verificar o fluxo real autorizado separadamente; nunca expor conteúdo privado ao provider sem autorização.

Preservar os 60 itens e provas existentes, sem apagar requisitos nem promover resultados. As exigências amplas permanecem no roteiro posterior; aplicar desde cada marco as proteções necessárias às capacidades ativas. O bloqueio de conclusão externa existente permanece até qualificado: definir e validar a entrega de leitura em conformidade com os contratos de evidência e conclusão, sem desativar garantias ou assumir que os testes anteriores a qualificam. Distribuição e aceite final continuam sujeitos aos gates próprios, independentemente de uma fatia funcional estar pronta.


Ver `proposal.md` para a motivação. A baseline estrutural é `e312355`; a fila única incorpora os63 critérios restantes de `rust-agent-sidecar-architecture`, `unify-agent-verification-and-recovery` e `agent-proactive-task-completion`. A checklist proposta possui 35/68 tarefas marcadas e 33 abertas, incluindo oito marcos de entrega novos, nove deltas e 133 cenários ativos. Após a mudança de modelos, a auditoria conservadora registra 1 origem implementada, 49 parciais e 13 sem prova; aceite `not-attested`. O congelamento anterior está preservado como histórico.

Este documento define o desenho vigente e a retomada; `implementation-evidence.md`, `traceability.md`, revisões de fechamento e relatórios por candidato preservam a cronologia. Um contrato auxiliar não fecha automaticamente uma tarefa inteira. Esta revisão de planejamento não renova evidência, hashes ou aceite do código em andamento.

### Estado de referência e trabalho restante

| Frente | Integração registrada | Critérios que continuam abertos |
| --- | --- | --- |
| Contratos, segurança e recuperação | 1.1–1.3,2.1–2.5 e6.1–6.5 concluídas; revisar os contratos/revisões de fechamento correspondentes | 2.6: todas as fronteiras de navegação/formulário/clipboard/arquivo/share, feedback e exportação; proteção parcial não comprova ausência universal de vazamento |
| Observação | 3.1–3.4 concluídas: observação rica, contexto/consulta, captura limitada e validação de alvos; ver as revisões de fechamento correspondentes | Critérios independentes de efeito/entrega5, intervenção7.1, UI/E2E9.3 e qualidade real9.4–9.6 permanecem; recursos4.7/10 e distribuição não são atestados por contratos de alvo |
| Modelos | 4.1–4.6 concluídas em seus critérios; `fixed-visual-native-rpc-contract.md` distingue transporte nativo de qualidade real | 4.7: lifecycle, concorrência, filas/workers, buffers e residência;9.4–9.5: qualidade real local e multimodal |
| Efeito e entrega | Há contratos de avaliação, reconciliação e correlação já ligados ao runtime | 5.1–5.4: completar os critérios integrais, contexto suficiente, ausência de falso sucesso e resposta sustentada nas fontes |
| Persistência e intervenção | 7.1–7.5 concluídas: intervenção em sessão com troca de aba/janela, invalidação e retomada; memória como hipótese, journal operacional, dados privados e recuperação após reinício com observação nova, orçamento preservado, sem replay e entrega antes/depois do ACK | 9.3: E2E restante;8.3 concluída conforme agent-ui-state-matrix-closure-review.md |
| Ferramentas e resultado terminal | 8.1 concluída; busca/zoom, criação/ativação/fechamento de abas e rota terminal opt-in têm contratos próprios; finalizador/journal/worker/inbox/continuação já possuem incrementos | 8.2: entregas OS/arquivo/PDF/clipboard/share e lifecycle;8.3 concluída no contrato de estados de UI;8.4 concluída no contrato diagnostic-recovery-chain; fechamento físico padrão continua desabilitado no main (`terminalWindowCloseEnabled: false`) |
| Aceitação | 9.1 preserva124 cenários/63 origens; adoção tipada adiciona cinco cenários sem aceite; ensaios reais locais registram reprovações | 9.2–9.6,10.1–10.8 e11.2–11.3: integração completa, modelos reais, qualidade, recursos, três plataformas, assinatura/instalação e gates do mesmo candidato |

A ampliação de campo/AX integra o fechamento3.2. Captura e estabilização integram o fechamento3.3. Conferir as revisões e os hashes por candidato; atualização do inventário não renova evidência histórica. Os critérios de qualidade real e distribuição permanecem abertos.

## Goals / Non-Goals

**Goals:** um único plano de execução/aceitação; fechar as fronteiras do agente; completar recuperação, entrega e retomada sem reintroduzir outro controlador; comprovar comportamento e artefatos por alvo.

**Non-Goals:** refazer a limpeza concluída, trocar Electron, criar multiagentes ou banco vetorial, redesenhar a UI, comprar credenciais/certificados, publicar automaticamente ou implementar todo o roadmap browser-only.

## Decisions

### 1. Fonte única e preservação do já entregue

Esta change substitui a fila restante das três changes de origem. Seus arquivos e checkboxes ficam como histórico e evidência parcial, com aviso de encaminhamento. Não serão marcados como implementados por terem sido transferidos. Não executar/arquivar em paralelo deltas sobrepostos: a tarefa11.1 reconciliou uma vez cada capability com a spec principal e classificou cada origem restante como incorporada, preservando sua classificação de implementação e os critérios ainda pendentes. As origens não foram arquivadas.

As specs novas `agent-effect-verification` e `rust-agent-sidecar-runtime` incorporam capabilities agora sincronizadas no catálogo principal pela tarefa11.1, sem atribuir a esta execução a implementação de sua baseline. As specs atuais que citam Node in-process, loop removido ou visão obrigatória recebem deltas coerentes. Registros históricos não justificam ressuscitar essas escolhas.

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

### 5. Provedores externos e desativação de modelos embarcados

Desativar Qwen2.5-0.5B, ShowUI-2B e Laya no caminho ativo, inclusive inicialização, downloads, seleção, inferência e fallback; preservar código, pesos existentes e evidências para estudo futuro sem apagá-los. Perfis configurados com backend embarcado devem receber estado claro de indisponibilidade e orientação para escolher um provedor; nenhuma migração silenciosa ou envio remoto automático. Remover a obrigação de residentes e de runtimes/recursos embarcados do candidato, verificando também IPC e caminhos alternativos.

Manter suporte a OpenAI, Gemini, Claude e Ollama; esta rodada avalia exclusivamente a OpenAI com `gpt-5-mini`. O processamento é remoto: aplicar proteção de egress e respeitar consentimento de imagem por perfil. Testes usam páginas e imagens sintéticas e não incluem dados reais privados. Modelo, endpoint e configurações são fixados e registrados, sem inferir aceitação apenas da conexão.

Registrar `text`, `grounding`, `image_input` e `visual_reasoning` por modelo e destino. A OpenAI anuncia visão para o modelo escolhido, mas a capacidade efetiva exige prova com imagens recebidas e avaliações independentes; screenshot segue sob demanda, com consentimento. Sem evidência suficiente de texto ou visão autorizada, preservar incerteza e recuperação, sem alegar sucesso. Os demais provedores permanecem suportados sem alegação de avaliação real nesta rodada.

Chamadas limitam tamanho, prazo, cancelamento e repetição; respostas são validadas antes de ação, sem executar saídas parciais. Conteúdo de páginas continua não confiável. A avaliação do contrato tipado mantém autoridade nativa, observação atual e avaliações independentes.

### 6. Efeito, entrega, diagnóstico e assistência

Separar resultado operacional, efeito `confirmed/not_confirmed/uncertain`, impacto e entrega `complete/pending/uncertain`. Aceitar efeito apenas com evidências das observações correspondentes. Avaliação do objetivo ocorre após efeito relevante ou evidência material nova e também quando o modelo propõe finish; deduplicar por tarefa/revisão/evidência.

Para pedido de abrir resultados, resultados podem bastar. Para pesquisar e responder/sintetizar, produzir a resposta sustentada nas fontes atuais é parte da entrega. Não concluir com citação isolada do campo ou snippet nem acrescentar relatório não solicitado. Testar ambas as intenções em páginas variadas.

Identidade de repetição combina ação e parâmetros normalizados, alvo/proveniência, expectativa, requisito pendente e fingerprint de estado material. Repetição sem nova informação aciona diagnóstico antes do despacho. O ledger mantém hipótese, estratégia, evidência nova, resultado operacional, efeito/impacto e razão de encerramento. Reexecução só com mudança relevante ou justificativa verificável, não apenas texto diferente na hipótese.

Toda saída (parsing, decisão vazia, finish inválido, enqueue inválido, falha de modelo, repetição e falta de progresso) deve passar pela mesma política. Isso inclui falha de grounding e incompatibilidade de alvo detectadas antes do despacho, além de avaliação indisponível de efeito ou entrega: adaptadores relatam estágio e motivo tipados, sem decidir assistência ou reiniciar o loop por texto de erro. Uma proposta comprovadamente não despachada pode ser encerrada uma única vez no contexto atual; resultado desconhecido após despacho exige observação/reconciliação e não autoriza replay. Falha de grounding não conta como execução/refutação de uma estratégia externa, nem como falha do provider de planejamento. Cancelamento, contexto obsoleto e perda de infraestrutura permanecem distintos de falha de raciocínio. Recuperação externa distingue solicitada, proposta, executada, verificada/refutada e indisponível. Receber sugestão não esgota recuperação; executar e verificar a estratégia é parte do ciclo. Contadores por rodada e acumulados são distintos e limitados. Orientação humana pode abrir rodada limitada, não apagar histórico ou orçamento global.

Assistência requer contribuição específica que só o humano pode fornecer ou recuperação realmente esgotada sem próxima investigação segura. Limite suave revisa progresso; teto global suspende com checkpoint. Não identificar CAPTCHA/MFA/credencial como licença para automatizar desafio: apresentar dependência humana e preservar a tarefa.

### 7. Intervenção, memória e retomada após crash

Interação direta do usuário com o documento da tarefa pausa novas mutações, invalida decisões antigas e produz nova observação; alterações de origem desconhecida não viram demonstrações humanas. Atividade no chrome, em outra aba ou em outra janela não é mudança do documento vinculado. A tarefa pode continuar em segundo plano na mesma aba, sem selecioná-la nem roubar foco. Retomada automática após cessar intervenção no documento ocorre na mesma tarefa **dentro da sessão**. Após reinício/crash, a retomada depende de decisão explícita e reconciliação do contexto recuperado.

Adicionar journal/checkpoint transacional versionado por perfil com objetivo sanitizado, revisão, orçamento, ledger compacto, expectativa pendente, estágio de despacho/avaliação e referências mínimas. Persistir antes/depois das fronteiras relevantes para distinguir ação não despachada de resultado desconhecido. Não persistir aprovações como reutilizáveis. Não repetir automaticamente ações não idempotentes ou incertas. Se a sanitização impede reconstruir uma informação necessária, solicitar essa informação novamente em vez de armazenar segredo. Migração com backup/rollback e corrupção/interrupção testados.

Privado permanece em memória e é descartado com seu contexto. Separar journal operacional de memória de experiências: o primeiro restaura execução interrompida; a segunda só aprende episódios sanitizados e sucesso final verificado. Memória é hipótese com proveniência, nunca autorização nem substituto da observação atual. Incluir intervenção/recuperação sem transformar hipótese em fato.

### 8. Ferramentas nativas e interface

Criar contratos de ferramenta para capacidades já existentes: criar/ativar/fechar abas; find; zoom; salvar página/PDF; copiar URL e compartilhar. Usar serviços compartilhados com um contexto interno de tarefa validado, sem forjar remetente IPC. O bloqueio de mutações durante o agente deve distinguir comando autorizado daquela tarefa de ação manual concorrente; não desativar a proteção global para acessar `PageToolsDispatcher`.

Troca autorizada de aba atualiza escopo da tarefa e invalida alvos antigos. Fechamento de sua própria aba tem tratamento terminal/transferência explícita. Diálogo aberto não prova arquivo salvo, impressão concluída ou compartilhamento enviado. Preservar consentimento de destino/OS, paths limitados e cancelamento. Ações indisponíveis em plataforma não são simuladas por cliques.

Para a última aba, preservar as duas políticas existentes. Em `new-tab`, validar a substituta no mesmo perfil/janela, preparar sua proteção privada antes de navegar, transferir a tarefa antes de destruir a origem e observar o resultado; efeito parcial, cancelamento ou mudança de política não autorizam replay. O incremento `native-last-tab-replacement-contract.md` comprova oito variantes físicas pelo chat/runtime, com modelos/consentimento de fixture, sem atestar NewTabData IPC, UI renderizada ou qualidade real. Em `close-window`, completar a integração com resultado terminal e shutdown supervisionado: o encerramento não pode matar o sidecar antes da reconciliação, fabricar uma página posterior nem perder o registro sanitizado aplicável ao perfil. Retomada durável normal e execução privada somente em memória seguem os critérios de7.3–7.5; um recibo mínimo não fecha essas tarefas. A escolha OS real de beforeunload e o lifecycle completo permanecem critérios de integração próprios; conferir os relatórios por candidato antes de atribuir cobertura. Nenhuma variante autoriza alterar silenciosamente a preferência do usuário.

Eventos tipados e ordenados alimentam a UI com fase, motivo, correlação e status da evidência. Espera/assistência/suspensão liberam interação e preservam contexto; sucesso só acompanha entrega. Revisar `global.d.ts`, traduções e progress events; nenhum evento sem listener ou texto bruto de página em telemetria de diagnóstico.

### 9. Aceitação por camadas e candidato exato

| Camada | O que comprova | O que não substitui |
| --- | --- | --- |
| Contratos/unitários | estados, limites, permissões, parsing | modelo real ou browser instalado |
| Fixtures determinísticas com Electron/Rust | integração, ação única, transporte, corridas | qualidade do raciocínio/provider |
| Modelos reais + holdout | entrega, diagnóstico e segurança nos cenários | todas as páginas possíveis |
| Pacote instalado nativo | runtimes, assinatura, instalação e recursos por alvo | aceite em outra plataforma |

Antes de executar, congelar matriz de cenários e ground truth independente, fixtures, configuração/modelos e critérios. Exigir no mínimo três execuções independentes dos cenários críticos por configuração aplicável: modelo Ollama Cloud autorizado com texto e imagem sintéticos, e controles sem capacidade visual ou sem consentimento. Comparar provider indisponível com falha de raciocínio, nunca contar não executado como aprovado.

Reprovar qualquer falso sucesso, ajuda prematura quando há passo seguro, repetição ilimitada, ação negada executada, mistura de perfil ou vazamento nos cenários obrigatórios. Incluir ausência de submissão, resultado já entregue, autocomplete/calendário, ação sem efeito, mudança irrelevante, erro com/sem navegação, página dinâmica, imagens contraditórias, intervenção, cancelamento, crash e ataques. Variantes holdout mudam semântica/estrutura; nenhuma regra por site entra na implementação.

Relatórios versionados registram revisão/configuração/hardware, hashes de modelo/runtime/pacote, tentativas, loops, ajuda, efeitos, entrega, p50/p95, recursos e motivos de falha sanitizados. Fixtures usam dados sintéticos e credenciais fora dos arquivos. Ensaios anteriores de Laya são históricos e não são gates do novo escopo; fixture não satisfaz aceite de modelo externo real.

### 10. Plataformas, desempenho e release

Manter macOS arm64, Windows x64 e Linux x64 como alvos de distribuição do navegador e sidecar. O candidato ativo não exige pesos ou runtimes dos modelos embarcados; deve iniciar sem Ollama instalado e informar corretamente quando o provedor configurado estiver indisponível. Assinatura, instalação, upgrade, rollback e validação por alvo continuam aplicáveis sem compra de credenciais nem publicação automática.

Medir abertura, UI, CPU, memória, latência das chamadas e cancelamento sob carga com protocolo, hardware e budgets justificados; distinguir processamento remoto e latência de rede. Não apresentar tempos de fixtures como inferência real.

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

## Retomada e evidência por incremento

A ordem executável está em `tasks.md`; seus55 IDs, descrições e checkboxes permanecem intactos. Cada incremento deve apontar tarefa proprietária, critério ainda ausente, fontes alteradas, configuração e prova pertinente, sem duplicar checklists em contratos ou notas históricas.

A leitura adicional conserva a autoridade Rust: o modelo pede evidência por referência atual; o host adquire e sanitiza novamente; o recibo é aceito antes de consumir a informação no ciclo. Referência de leitura não vira seletor nem autorização de ação. Conteúdo indisponível/truncado exige limitação explícita; não demonstra ausência. Ampliar aquisição ou otimizar AX exige repetir os testes de escopo e privacidade, sem eliminar a acessibilidade para fazer o smoke passar. Os limites de captura devem abranger o caminho real de aquisição, cancelamento e recursos.

O fechamento terminal deve preservar resultado incerto, consentimento e orçamento, com persistência normal sanitizada e execução privada apenas em memória. Antes de habilitar descoberta padrão, conferir avaliações independentes, recuperação/continuação sem replay, negativa/cancelamento/renderer ausente/quit e entrega visível. A existência de callbacks, journal ou finalizador não atesta a matriz inteira.

A limpeza de legado já entregue não será repetida. Em11.1 conferir consumidores/resíduos e sincronizar specs/origens com evidência: DOM-first e Laya residente se instalado são decisões vigentes; memória vetorial e classificação Laya não implementadas não retornam como promessas. As origens permanecem históricas até reconciliação final, sem marcar transferência como implementação.


7.2 concluída conforme `experience-transfer-closure-review.md`: memória sanitizada integra recuperação/intervenção e transfere hipóteses com proveniência sem pular autorização/avaliação atuais. Resta7.1, qualidade real e demais gates;7.4 foi encerrada pela revisão posterior abaixo.


7.3 concluída conforme `operational-journal-closure-review.md`: journal versionado, transacional e sanitizado, hooks duráveis e falhas bloqueantes revalidados.7.4 foi encerrada pela revisão posterior;8.3 conserva seus critérios completos de estados de UI;7.5 foi concluída pela revisão posterior abaixo.


7.5 concluída conforme `private-recovery-closure-review.md`: execução privada em memória, teardown sem persistência, isolamento normal/privado e reentrada explícita de todos os campos removidos.7.4 foi encerrada pela revisão posterior de reconstrução sem replay;9/10 conservam qualidade e distribuição reais.


### Fechamento 7.4 — reconstrução e retomada após reinício

`recovery-restart-closure-review.md` confere cada critério de7.4. Os cinco pontos de crash do App real e seis de crash do sidecar cobrem planejamento/despacho/efeito e fronteira de entrega. Antes da publicação, recibo pronto mantém Suspended; depois do ACK durável, Completed não reaparece no catálogo nem provoca planejamento/efeito novo. Catálogo não reivindica tarefa; retomada explícita reobserva destino atual, conserva orçamento e não reutiliza autorização/ação antiga.106 testes de destino/IPC e414Rust(8ignorados) revalidados; fonte de produto e compilados iguais ao selo whole-app-recovery, cuja suíte completa3412TS permanece válida para esse mesmo produto. Fixture de modelo/consentimento/foco, flags contra oclusão e breakpoints de timing são declarados. A tentativa intermediária de leitura do renderer enquanto main pausado precisou intervenção do debugger e não integra a prova final.

Somente7.4 muda para concluída:26/55,29 abertas. Origens agent-proactive-task-completion:2.3 e:5.4 permanecem parciais pelos critérios restantes de5.3/8.3/9;14implementadas/36parciais/13sem prova,124cenários/63origens e aceite not-attested. Restam7.1,8.3,9.3, qualidade real e distribuição/recursos, sem transformar fechamento de contrato em aceite de produto. A tabela histórica anterior deve ser lida com esta atualização: reconstrução durável já foi entregue; os critérios compartilhados continuam abertos por seus outros proprietários.

### Trilha de recuperação concluída (8.4)

Ver diagnostic-recovery-chain-contract.md. Referências efêmeras de expectativa/evidência, códigos de descarte/ACK e decisão Rust ligam a cadeia inteira sem conteúdo bruto. Três processos nativos usam julgamentos simulados e preservam os gates de qualidade real e distribuição.

### Contexto e consulta concluídos (3.2)

partial-observation-flow-contract.md e sua revisão reúnem preservação de contexto, seleção/consulta e incerteza de fonte parcial. A implementação está provada em contratos/fixtures nativas; não equivale a acerto semântico de modelos reais ou aceitação de release.


Fechamento de3.3: capture-stabilization-closure-review.md e visual-frame-flow/closure-review.json mapeiam captura, overlays, proveniência, estabilização, limites e cancelamento. Origem unify-agent-verification-and-recovery:3.2 implementada;:3.4 permanece parcial. Provas nativas com respostas semânticas controladas; qualidade real, recursos globais e release não atestados.


Fechamento de3.4: actionability-closure-review.md confere cada critério original com três rodadas dos oito harnesses atuais,24processos/411casos nativos. Modelos/Rust/chat/UI não participam desses ensaios de componente; provas de integração do predecessor mantêm seu escopo e produtores. Sem promoção de origens;18/32/13,not-attested.


Reconciliação normativa11.1 concluída: ver main-spec-reconciliation-review.md. Nove deltas e124cenários incorporados,63origens mapeadas sem promover implementação ou aceite. As30specs principais passaram na validação estrita; isso não substitui os gates de execução, qualidade real e distribuição.


### Disponibilidade de validação confirmada

Disponibilidade histórica: ainda não havia hosts Windows x64/Linux x64 nem avaliador multimodal autorizado. A decisão posterior permitiu ensaios no Mac com deepseek-v4.1-flash:cloud e dados sintéticos; uma nova decisão selecionou gemma4:31b-cloud para a rodada vigente; os demais alvos permanecem pendentes.


Prova técnica macOS de10.2 concluída conforme macos-packaged-agent-runtime-review.md: pacote nativo com Qwen/ShowUI/Laya reais, três perfis/processos, hashes/recursos e main/chat Qwen visível. ShowUI passa a carregar somente mediante pedido de imagem; abrir painel não inicia warmup. A série anterior reprovada fica preservada. 32/55,23 abertas;18/32/13 e not-attested. 4.7 mantém recursos/actor e limites restantes; assinatura/instalação limpa/outros alvos seguem obrigatórios nos gates próprios.


### Contrato de chamada multimodal concluído na origem5.6

provider-time-budget-closure:origem unify-agent-verification-and-recovery:5.6 implementada no contrato de chamada multimodal. Guarda e reparo visual usam deadline monotônico;16testes novos,15falhas anteriores. Processo Node antigo aceita3respostas vencidas com event loop bloqueado;3atuais recusam9 e preservam3controles. Nove processos SDK/nativo,3porprovider,com prazo/abort/drain/ping/reuso/shutdown;fixos usam binário de teste e roteamento/chave locais,sem modelo/conta. Fixture thread-local transferida explicitamente ao ator sob cfg(test),sem escopo recusa rede/credenciais;2testes Rust novos,598passam/9ignorados. Timeout de fixture anterior preservado,sem prova de destino exclusivamente local e excluído. Inventário ampliado88→89 para incluir helper antes omitido;2JSalterados,87outros/releaseRust recompilado idênticos. Tasks33/55,22abertas;origens21/29/13,not-attested. Recursos/captura global/qualidade/plataformas e decisão tipada permanecem;ver review/selo.


### Expectativa tipada aprovada para5.1

Aplica-se typed-expectation-contract.md. Texto livre explicativo deixa de ser o único critério observável; o modelo propõe sujeito/predicado fechado e o ator preenche autoridades após validar observação, privacidade, destino e compatibilidade. Exigir capacidade agent.typed-effect-expectation.v1 antes de migrar admissão; pares antigos/checkpoints históricos não recebem conversão implícita. Preservar evidências/consumo único/orçamentos e avaliações independentes5.2–5.4. A escolha posterior usa provedores externos; revisão semântica anterior reprovada não será habilitada. Integração e avaliação real continuam pendentes.

No Unix, a supervisão dos workers GGUF deve sobreviver à queda do sidecar: o próprio executável entra em modo interno de supervisor, recebe configuração limitada por pipe privado e é pai do worker, preservando a identidade do grupo até o encerramento. O fechamento do pipe aciona a limpeza; o encerramento normal só é confirmado após o supervisor retornar sucesso. O caminho Windows mantém o Job Object existente. Esta decisão não atesta falha forçada do próprio supervisor, descendentes que escapem do grupo, ausência de sobreposição durante restart, comprovação durável para o cliente, empacotamento ou outros alvos; esses critérios permanecem abertos.

## Precedência da revisão de modelos externos

A decisão de desativar os embarcados substitui as obrigações anteriores de residência Laya, Qwen/ShowUI e supervisão GGUF no produto ativo. Menções posteriores a modelos embarcados documentam provas históricas, não requisitos vigentes. Não apagar evidências nem pesos do usuário. A reconciliação das specs e tarefas deve registrar o escopo substituído e as novas verificações sem promover itens por simples transferência.

## Revisão semântica separada da conclusão externa

Respostas externas somente de leitura sobre conteúdo público podem concluir quando validação local confirma fonte HTTPS atual, título, URL canônica e citação textual exata da mesma página. A resposta mantém a referência e a citação visíveis; isso fornece proveniência, não uma prova completa da correção semântica de cada frase. Essa via não cobre imagens, dados protegidos, ferramentas nativas ou efeitos mutáveis. Esses casos continuam exigindo revisão independente qualificada e correlacionada; até essa qualificação, falha, schema inválido, divergência ou alteração de contexto preserva incerteza e recuperação. Revisão semântica não substitui autorização, verificação de efeito, contrato tipado ou entrega confirmada. O mesmo modelo pode repetir erros; não há garantia universal e ativação como via confiável depende de qualificação real independente em positivos, negativos, adversariais e holdout, com três processos por cenário crítico. A avaliação inclui o chat real e recibo, não apenas resultado do harness. Imagens sintéticas exigem consentimento.
