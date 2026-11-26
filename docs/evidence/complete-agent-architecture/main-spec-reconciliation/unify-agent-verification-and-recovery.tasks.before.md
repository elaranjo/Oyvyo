> **Fila restante incorporada em 2026-10-29:** executar `complete-agent-architecture` como plano único. Os itens abertos abaixo são histórico de critérios pendentes/parciais, mapeados individualmente em [traceability.md](../complete-agent-architecture/traceability.md); transferência não significa conclusão. Não implementar ou arquivar estes deltas em paralelo.

## 1. Contratos e compatibilidade

- [x] 1.1 Mapear em documento técnico curto os pontos ativos de decisão de progresso, ajuda e conclusão em `browser_task_runtime.ts`, `assistant_response.ts`, `main/chat.ts` e sidecar; relacionar cada saída ao proprietário Rust proposto e verificar que parsing, decisão vazia, conclusão inválida, limites e intervenção estão cobertos.
- [x] 1.2 Adicionar aos tipos de `oyvyo-core` expectativa, resultado operacional, avaliação independente de efeito/impacto e evidência referenciada; verificar serialização e rejeição de avaliações sem expectativa ou com referências inválidas em testes Rust.
- [x] 1.3 Evoluir `protocol.rs` e `rust_sidecar_client.ts` com tarefa, revisão do objetivo, ação, geração e capacidade `agent.effect-verification.v1`; verificar round-trip Rust/TypeScript, campos opcionais legados e negociação com sidecar antigo em testes de contrato.
- [x] 1.4 Definir estados tipados de recuperação externa, falhas de inferência, contadores separados e motivos de assistência/suspensão; verificar que falha de provider, proposta recebida e estratégia executada são representáveis sem compartilhar o mesmo indicador booleano.
- [x] 1.5 Definir limites configuráveis de captura, payload, prazo de inferência e estabilização, com valores iniciais documentados e validação nos dois lados do protocolo; verificar rejeição de limites inválidos e payload acima do teto sem alocação ilimitada.

## 2. Verificação como etapa do runtime

- [x] 2.1 Introduzir no runtime Rust a etapa de verificação entre observação pós-ação e continuação dependente; verificar por teste de transições que nenhuma ação dependente ou conclusão ocorre antes da avaliação válida.
- [x] 2.2 Fazer o planejamento gerar expectativa observável relacionada ao objetivo, corrigindo expectativas tautológicas dentro do orçamento de planejamento; verificar casos válidos, expectativa ausente e expectativa que apenas repete o comando.
- [x] 2.3 Separar sucesso operacional de confirmação do efeito em `browser_task_runtime.ts` e resultados enviados ao sidecar; verificar que alteração de foco, dimensão, URL ou assinatura e execução de `wait` não concluem passos sozinhas.
- [x] 2.4 Implementar avaliação independente de efeito e impacto, incluindo ausência de mudança, alteração irrelevante, erro visível e efeito parcial após erro operacional; verificar a matriz em testes parametrizados sem condições específicas de sites ou widgets.
- [x] 2.5 Desacoplar `apply_previous_effect_assessment` do planejamento seguinte, preservando evidência até reconciliação autoritativa; verificar que a expectativa é consumida uma única vez e que contadores não encerram recuperação antes da avaliação pendente.
- [x] 2.6 Implementar invalidação por revisão do objetivo e geração de observação e permitir apenas investigações que não dependam de efeito incerto; verificar resposta atrasada, navegação em voo e investigação segura após avaliação inconclusiva.

## 3. Observação e transporte visual

- [x] 3.1 Associar observações estruturadas, mudanças externas e frames à mesma geração, perfil e aba no adaptador Electron; verificar detecção de captura inconsistente e isolamento entre abas com testes de corrida.
- [ ] 3.2 Capturar frames antes/depois quando necessários, removendo overlays e declarando ausência de frame anterior; verificar em fixture visual que a avaliação recebe a tela correta e não inventa comparação quando só há imagem posterior.
- [x] 3.3 Implementar estabilização limitada e observação de páginas continuamente dinâmicas; verificar que animações não geram espera infinita e que a instabilidade relevante chega ao avaliador.
- [ ] 3.4 Transportar imagens transitórias pelo contrato negociado, limitando bytes/dimensões e liberando buffers em resposta, cancelamento e invalidação; verificar payload excessivo, cancelamento durante captura e ausência de imagens/base64 em logs e memória persistida.

## 4. Laya, percepção e raciocínio local

- [ ] 4.1 Criar entrada de triagem Laya com objetivo, expectativa, resumo antes/depois, limitações e histórico relevante; verificar que o gate de timing não é confundido com verificação e que truncamento relevante mantém a avaliação incerta.
- [ ] 4.2 Implementar roteamento conservador para Laya indisponível, inicializando, com baixa confiança ou evidência contraditória; verificar que esses casos procuram avaliação disponível sem confirmar sucesso nem pedir ajuda diretamente.
- [ ] 4.3 Conectar o frame original ao modelo local multimodal que efetivamente raciocina sobre imagem e efeito; verificar que ShowUI pode fornecer evidência auxiliar, mas uma descrição intermediária ou modelo apenas textual nunca confirma sozinho o resultado visual.
- [ ] 4.4 Substituir expectativas genéricas dos verificadores locais pela expectativa da ação e evidências atuais; verificar parsing, proveniência do frame, citações de evidência inexistentes e contradição entre DOM e imagem sem promover resultado inválido a confirmação.
- [ ] 4.5 Criar replay de triagem com conjunto de calibração separado do holdout, incluindo português, estados incompletos e mudanças irrelevantes; entregar relatório de erros e limiares, mantendo Laya consultivo quando a calibração não sustentar dispensa de avaliação adicional.

## 5. Escalonamento multimodal real

- [ ] 5.1 Resolver capacidades efetivas dos modelos local e externo selecionados, incluindo entrada visual, raciocínio visual e disponibilidade; verificar modelo apenas textual, modelo visual sem capacidade de raciocínio adequada, modelo multimodal indisponível e configuração externa ausente sem inferir capacidade só pelo nome do provider.
- [x] 5.2 Estender o adaptador Rust Ollama para payload visual nativo e resposta tipada de verificação; verificar contrato de imagem, expectativa, timeout e erro com servidor de teste que inspecione o corpo recebido.
- [ ] 5.3 Estender o adaptador Rust Anthropic para payload visual nativo e resposta tipada de verificação; verificar estrutura multimodal, erro de autenticação e cancelamento sem executar conteúdo parcial.
- [ ] 5.4 Estender o adaptador Rust Gemini para payload visual nativo e resposta tipada de verificação; verificar imagem, contexto da expectativa e tratamento de resposta inválida no contrato do adaptador.
- [ ] 5.5 Implementar roteamento local → externo com o mesmo objetivo, expectativa, imagem real e histórico de hipóteses; verificar que a avaliação visual chega diretamente a um modelo com raciocínio visual e que fallback textual ou descrição auxiliar não se apresenta como verificação da imagem.
- [ ] 5.6 Aplicar prazo por chamada, uma repetição para falha transitória e nenhuma repetição automática de autenticação/capacidade sem mudança de configuração; verificar contadores distintos, cancelamento e descarte de respostas de gerações antigas.

## 6. Recuperação e decisão de pedir ajuda

- [x] 6.1 Substituir `external_recovery_attempted` pelo ciclo solicitado/proposto/executado/verificado, incluindo indisponibilidade; verificar que receber uma sugestão não dispara ajuda antes de sua execução autorizada e avaliação.
- [ ] 6.2 Registrar hipóteses, estratégias e informação nova em cada tentativa; diante de efeito não confirmado, revisar a ação anterior contra sua expectativa, identificar qual transição faltou e propor alternativa sustentada pelo estado atual, distinguindo repetição sem aprendizado de tentativa justificada; verificar estratégias diferentes que repetem a mesma hipótese e estratégia repetida por mudança real de estado.
- [ ] 6.3 Encaminhar todas as saídas locais de inferência, parsing, decisão vazia, conclusão inválida, enqueue inválido, pedido prematuro de ajuda e ausência de progresso à política comum; verificar por testes parametrizados que o runtime reavalia passos incompletos e escala quando existe modelo adequado e a recuperação local não produz próxima ação fundamentada.
- [x] 6.4 Separar limites de reparo de planejamento, ações, estratégias, falhas de provider e teto global; verificar que os gatilhos atuais de quatro reparos e dois episódios sem progresso provocam revisão/escalonamento, não assistência automática.
- [ ] 6.5 Implementar elegibilidade central de assistência com razão estruturada, evidência do bloqueio, tentativas, situação externa e contribuição humana esperada; verificar rejeição de ajuda por baixa confiança ou por um passo parcial quando resta ação fundamentada, e aceitação imediata de dependência exclusivamente humana comprovada.
- [ ] 6.6 Remover pedidos diretos de ajuda por limite suave ou inconclusão nos adaptadores e encaminhar esses eventos ao runtime; verificar que todos os pedidos emitidos no caminho ativo possuem decisão de elegibilidade correlacionada.
- [x] 6.7 Implementar revisão de orçamento suave e suspensão explícita no teto global, preservando checkpoint e sem auto-reset por orientação; verificar tarefa retomável, nenhuma ação após teto e diferença observável entre assistência, suspensão, falha terminal e cancelamento.

## 7. Intervenção humana, conclusão e memória

- [x] 7.1 Integrar eventos de atividade em `main/tabs.ts` e runtime distinguindo agente, humano e desconhecido; verificar que atividade humana interrompe novas mutações e mudanças de origem desconhecida exigem reconciliação sem atribuição falsa.
- [x] 7.2 Implementar retomada automática após atividade humana cessar e observação reconciliada, inclusive quando o agente não pediu ajuda; verificar mesma identidade da tarefa, preservação de orçamento, ausência de disputa de foco e descarte de planos atrasados.
- [x] 7.3 Preservar histórico e limites no caminho de orientação de chat, atualizando revisão apenas quando houver alteração real do objetivo; verificar “se vira” sem reset e mudança de objetivo invalidando expectativas antigas.
- [ ] 7.4 Adicionar verificação da entrega solicitada antes de conclusão, usando interpretação do objetivo e evidências atuais; verificar busca por resultados, pesquisa com resposta e conclusão sem comandos que ainda deixa trabalho pendente, sem regras por nome de site ou palavras-chave.
- [ ] 7.5 Integrar episódios de recuperação e intervenção à memória sanitizada existente; verificar que sucesso de tarefa exige confirmação final, hipóteses não viram fatos e persistência não contém consultas, valores de formulários, páginas ou imagens brutas.
- [ ] 7.6 Usar memória recuperada como hipótese condicionada ao estado atual, com proveniência e resultado anterior; verificar reutilização em página diferente e rejeição de experiência incompatível sem pular autorização ou verificação.

## 8. Ligação de produção, eventos e interface

- [ ] 8.1 Ligar o ciclo completo em `src/main/chat.ts`, passando capacidades e observações aos contratos do runtime; verificar em teste de integração que a entrada real de chat alcança verificação local e escalonamento, sem depender de instanciar manualmente um helper nos testes.
- [ ] 8.2 Reconciliar `assistant_response.ts`, `local_models.ts` e `embedded_models.ts` com a autoridade Rust, removendo fallback prometido apenas em comentário e decisões concorrentes no caminho ativo; verificar que verificadores retornam evidência e somente o runtime decide progresso/assistência.
- [ ] 8.3 Atualizar eventos, `global.d.ts`, UI e traduções para verificação, recuperação, escalonamento, intervenção, ajuda e suspensão; verificar que espera/suspensão/cancelamento liberam a interação e que a interface preserva contexto sem anunciar sucesso indevido.
- [ ] 8.4 Emitir trilha sanitizada com IDs, gerações, timestamps, resultado operacional, efeito, impacto, estratégia e motivo de transição; verificar reconstrução inequívoca de preencher → pedido prematuro de ajuda sem submissão → orientação do usuário → submissão → verificação, sem expor consulta, página ou imagem bruta.

## 9. Regressões integradas e aceitação real

- [ ] 9.1 Criar matriz de rastreabilidade requisito → cenário → teste/avaliação, com ground truth e critérios de aprovação antes de executar avaliações; verificar cobertura de todos os cenários das três specs, incluindo incompatibilidade de protocolo e limites de recursos.
- [ ] 9.2 Criar fixtures determinísticas de entrada preenchida sem executar a ação subsequente que produz a entrega, valor desfeito após foco, ausência de mudança, mudança irrelevante, erro após navegação e operação lenta; verificar que o runtime reconhece a etapa parcial, reconsidera a ação que falta, continua por um próximo passo fundamentado e confirma seu efeito, sem lógica de widget/site e sem pedir ajuda enquanto houver caminho seguro.
- [ ] 9.3 Criar fixtures de escalonamento para conclusão local inválida, sugestão externa ainda não executada, estratégia externa confirmada, estratégia externa refutada e provider indisponível; verificar ordem recuperação → autorização → execução → avaliação → eventual assistência.
- [ ] 9.4 Criar testes integrados de intervenção não solicitada, orientação durante inferência, resposta atrasada, troca de aba, cancelamento e perda transitória/irrecuperável de conexão; verificar retomada automática ou estado terminal correto sem duplicar ações.
- [x] 9.5 Executar `npm run typecheck`, testes Vitest dos componentes alterados e `cargo test -p oyvyo-core -p oyvyo-agent-sidecar`; registrar resultados e corrigir regressões, incluindo suites `browser_task_runtime`, `rust_sidecar_client`, `visual_critic` e `chat_abort_and_ui_feedback` quando presentes.
- [x] 9.6 Validar a integração com `npm run smoke:sidecar`, `npm run smoke:showui` e `npm run smoke:browser`, adicionando ao smoke de navegador verificações reais de efeito e continuidade; comprovar que o smoke não considera apenas processo iniciado ou ferramenta despachada como sucesso.
- [ ] 9.7 Executar avaliações com modelos locais reais e navegador em páginas controladas e variantes holdout sem semântica padrão; incluir entrada sem submissão, seleção com confirmação, navegação inesperada, erro recuperável e intervenção, registrando se a próxima ação foi executada e verificada, conclusão real, ajuda prematura, falso sucesso, loops, latência e configuração dos modelos.
- [ ] 9.8 Executar avaliações reais com modelo externo multimodal de raciocínio visual configurado em casos em que o local não consegue continuar, e comparar com configuração sem externo; comprovar que o modelo recebeu a imagem real e expectativa, que a estratégia foi executada/verificada e que assistência só ocorreu quando elegível, deixando a tarefa pendente se modelos ou acesso necessários não estiverem disponíveis.
- [ ] 9.9 Entregar relatório de aceitação com resultados por cenário e pelo menos três execuções independentes de cada cenário crítico nas configurações aplicáveis; exigir ausência de falso sucesso, ajuda prematura e repetição ilimitada nas execuções obrigatórias, documentando falhas e repetindo somente após correção.
- [ ] 9.10 Ativar a capacidade integrada por padrão somente após aceitação, documentar negociação, parâmetros, diagnóstico e rollback para a capacidade anterior; verificar que desativação não perde checkpoints e não anuncia garantias de verificação indisponíveis, e validar os artefatos com `openspec validate unify-agent-verification-and-recovery --strict`.

## Reconciliação com implementação — 2026-10-29

Revisão solicitada pelo usuário após auditoria da arquitetura. A atualização conserva pendências de critérios compostos e de aceitação real; presença de uma API ou teste de transporte não demonstra a capacidade integral.

| Tarefas reconciliadas | Evidência existente |
| --- | --- |
| 3.1 | `browser_task_runtime.ts` compara observações antes/depois da captura e escopo; `rust_sidecar_client.ts` correlaciona frames. Testes `discards a visual assessment invalidated by navigation in flight and reevaluates fresh evidence`, `discards an authorized action if the CDP adapter switched to another tab` e `transports generation-bound before and after frames to external visual reasoning`. |
| 5.2 | `providers.rs::build_ollama_vision_body` e testes `sends_both_frames_and_expected_effect_to_configured_ollama_endpoint` e `maps_a_slow_provider_to_a_bounded_timeout_error`. |
| 6.1 | `ExternalRecoveryStatus`, estados de proposta/execução/avaliação e `assess_effect` no sidecar; testes de avaliação pendente consumida uma vez, escalonamento de planejamento inválido e conclusão tratada como proposta. |
| 6.4, 6.7 | Contadores locais/externos e orçamento global separados, revisão suave e suspensão retomável; testes `reviews verified progress at the soft action budget and continues without asking for help`, `global_action_budget_suspends_without_help_and_resumes_the_same_checkpoint` e preservação do ledger após orientação humana. |

Implementação parcial mantida pendente:

- 3.2, 3.4: frames antes/depois, limites e cancelamento têm cobertura parcial; ainda conferir remoção de overlays e liberação/redação em todos os caminhos.
- 4.1–4.2: triagem de efeito/conclusão está ligada, mas calibração, truncamento e fallback conservador completo ainda não foram demonstrados. O caminho local pode ficar sem avaliador quando o roteamento exige visão.
- 4.3: ShowUI localiza elementos; isso não comprova um modelo local que raciocina sobre o frame para confirmar o efeito.
- 5.1, 5.3–5.6: payloads nativos dos três providers, retry transitório e timeout existem; faltam provas completas de capacidade por modelo, cancelamento, autenticação e fluxo de recuperação. A preferência `allowRemoteScreenshotAnalysis` ainda não chega ao runtime atual.
- 6.2–6.3, 6.5–6.6: há ledger, escalonamento e `help_is_eligible`; ainda falta demonstrar todos os caminhos de saída e o diagnóstico genérico antes de assistência.
- 7.4–7.6: avaliação final e experiências verificadas já existem, mas resposta/síntese solicitada, episódios de recuperação/intervenção e reutilização segura precisam da cobertura integral prevista.
- 8.1–8.4: `main/chat.ts` já chama o runtime ativo, mas não foi demonstrada a entrada real de chat atravessando toda a matriz de verificação, escalonamento, eventos e interface.
- 9.1–9.4 e 9.7–9.10 continuam pendentes. Os itens 9.5–9.6 já marcados não foram reexecutados integralmente nesta revisão; sua marcação histórica não é nova evidência de aceitação.

Validação anterior nesta conversa: 141 testes TypeScript e 123 Rust aprovados; 1 teste real do Laya ignorado por exigir artefatos locais. Esses testes não substituem avaliação fim a fim com modelos reais.

Diretriz confirmada: observação DOM-first, visão somente quando necessária; Laya permanente quando instalado e disponível, sem vincular residência à abertura do painel.
