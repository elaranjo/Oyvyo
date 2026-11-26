> **Fila restante incorporada em 2026-10-29:** executar `complete-agent-architecture` como plano único. Os itens abertos abaixo são histórico de critérios pendentes/parciais, mapeados individualmente em [traceability.md](../complete-agent-architecture/traceability.md); transferência não significa conclusão. Não implementar ou arquivar estes deltas em paralelo.

## 1. Contratos e propriedade do loop

- [ ] 1.1 Mapear os contratos e transições de `unify-agent-verification-and-recovery` que esta mudança consome; entregar uma tabela objetivo → expectativa → execução → efeito/impacto → reconciliação → decisão e verificar que só o runtime Rust decide progresso, conclusão e assistência.
- [ ] 1.2 Definir o contrato estruturado de reconciliação (`complete`, `pending`, `uncertain`) com revisão do objetivo, geração da observação, referências de evidência e próximo requisito/ação quando pendente; verificar serialização e rejeição de avaliações sem referência atual ou de revisão antiga.
- [ ] 1.3 Definir a identidade genérica de tentativa repetida usando ação normalizada, expectativa, etapa pendente e evidência material; verificar que não depende de domínio, seletor, tipo conhecido de widget ou atributo semântico obrigatório.
- [ ] 1.4 Negociar a evolução do protocolo sem quebrar o contrato legado; verificar round-trip Rust/TypeScript, capacidade ausente, campos opcionais e rejeição segura de resposta incompatível.

## 2. Reconciliação proativa do objetivo

- [x] 2.1 Acionar avaliação do objetivo após cada efeito relevante verificado e observação que possa mudar a decisão, mesmo sem proposta `finish`; verificar que uma entrega comprovada é reconhecida pelo runtime e que a mesma evidência não dispara avaliações ilimitadas.
- [x] 2.2 Validar referências e evidências da resposta contra a tarefa, revisão e geração atuais; verificar que citações inventadas, observações antigas e respostas atrasadas resultam em `uncertain`, nunca em sucesso.
- [ ] 2.3 Implementar as transições `complete`, `pending` e `uncertain` com checkpoint e passos restantes; verificar que `complete` encerra sem novas mutações, `pending` volta ao próximo passo fundamentado e `uncertain` continua a investigação ou recuperação.
- [ ] 2.4 Vincular a conclusão ao pedido original, não ao sucesso operacional ou à mudança de página; verificar separadamente um pedido de abrir resultados e outro de pesquisar e fornecer uma resposta sustentada.
- [ ] 2.5 Preservar pedidos ambíguos sem inventar trabalho nem concluir por falta de evidência; verificar que uma avaliação incerta mantém a tarefa aberta e identifica que informação ou observação resolveria a incerteza.

## 3. Repetição e diagnóstico

- [ ] 3.1 Aplicar o gate antes da execução para ação equivalente no mesmo estado material; verificar que a repetição é bloqueada antes de chegar ao navegador e registrada como tentativa sem progresso.
- [ ] 3.2 Enviar ao raciocínio o objetivo, a expectativa, a ação anterior, a observação antes/depois, o efeito/impacto e as hipóteses tentadas; verificar que o diagnóstico aponta o passo que falhou e propõe observação ou estratégia fundamentada.
- [ ] 3.3 Autorizar novamente uma ação equivalente somente com evidência nova ou justificativa verificável; verificar tanto bloqueio no estado inalterado quanto repetição válida depois de uma mudança relevante.
- [x] 3.4 Manter tentativas repetidas e avaliações sem progresso no histórico da mesma tarefa sem reiniciar limites ou apagar evidência; verificar que orientação “se vira” não é requisito para acionar recuperação.
- [ ] 3.5 Tratar uma proposta de repetição do modelo como sinal para análise e recuperação, não como dependência humana; verificar que uma investigação segura restante impede pedido de ajuda.

## 4. Raciocínio e escalonamento visual

- [x] 4.1 Usar Laya para triagem estruturada de efeito e necessidade de análise adicional, sem atribuir a Laya a validação visual do frame; verificar que seu resultado sozinho não conclui uma entrega dependente de pixels.
- [ ] 4.2 Encaminhar imagem original, objetivo, expectativa e observação correlacionada a um modelo com capacidade efetiva de visão e raciocínio quando a evidência exigir interpretação visual; verificar o payload real recebido pelo adaptador e a rejeição de modelo apenas textual.
- [ ] 4.3 Escalar do raciocínio local para o modelo externo adequado quando o local não produzir avaliação ou próxima ação fundamentada; verificar que objetivo, histórico, expectativa e imagem necessária permanecem vinculados à mesma tarefa.
- [ ] 4.4 Tratar provider indisponível, capacidade incompatível e saída malformada como recuperação inconclusiva; verificar limites finitos, ausência de sucesso fabricado e assistência somente após a política central de elegibilidade.

## 5. Intervenção humana e assistência

- [x] 5.1 Suspender mutações e invalidar respostas planejadas ao detectar intervenção humana na aba da tarefa; verificar que eventos de origem desconhecida não são atribuídos indevidamente ao usuário.
- [x] 5.2 Após cessar a atividade humana, observar novamente, reconciliar a etapa e retomar automaticamente a mesma tarefa; verificar objetivo, orçamento e histórico preservados sem pedido de “devolver controle”.
- [ ] 5.3 Integrar assistência à política central já definida pela mudança relacionada; verificar que ajuda é rejeitada enquanto existir ação/investigação segura ou escalonamento aplicável ainda não avaliado, e admitida para dependência exclusivamente humana demonstrada ou recuperação realmente esgotada.
- [ ] 5.4 Expor estados distintos de execução, recuperação, escalonamento, espera humana, suspensão, cancelamento e conclusão; verificar que a UI não anuncia sucesso ao suspender nem perde o checkpoint ao aguardar ajuda.

## 6. Eventos e privacidade

- [ ] 6.1 Emitir eventos correlacionados para avaliação de objetivo, evidência, repetição bloqueada, diagnóstico, escalonamento e decisão final; verificar que uma sessão permite reconstruir a ordem das cinco verificações sem armazenar conteúdo bruto de página, consulta ou imagem.
- [x] 6.2 Invalidar eventos e avaliações vinculados a objetivo ou observação antigos após navegação ou intervenção; verificar que respostas obsoletas não autorizam ação nem mudam o estado da tarefa.

## 7. Regressões determinísticas

- [x] 7.1 Criar fixture genérica em que o agente preenche uma entrada mas ainda não executa a ação que gera a entrega; verificar que o objetivo permanece pendente, o runtime escolhe o próximo passo seguro e nenhuma ajuda prematura é apresentada.
- [x] 7.2 Criar fixture em que uma ação produz resultados visíveis e o planejador pede o mesmo clique novamente; verificar que o runtime reconhece a entrega se ela satisfaz o pedido e impede cliques adicionais.
- [ ] 7.3 Criar fixture em que a página muda sem efeito esperado, sem navegação, com erro após navegação e com observação inconclusiva; verificar respectivamente que a mudança não conclui, o efeito é avaliado, o erro leva à recuperação e a incerteza permanece explícita.
- [ ] 7.4 Executar os cenários em páginas controladas com e sem semântica/accessibility padrão; verificar resultados equivalentes sem branches por site, widget, rótulo ou sequência específica.
- [ ] 7.5 Testar objetivos que terminam em resultados visíveis versus objetivos que também exigem resposta, síntese ou outra entrega; verificar que o runtime não acrescenta nem omite trabalho com base no site.

## 8. Aceitação ponta a ponta

- [ ] 8.1 Criar matriz requisito → fixture/avaliação → evidência de aprovação para os dois cenários de regressão reais: ajuda antes de submeter e repetição após resultados visíveis; verificar inclusão de falso sucesso, recuperação, visão e intervenção humana.
- [ ] 8.2 Executar navegador controlado com modelo local real; verificar em pelo menos três execuções independentes de cada cenário crítico que a tarefa não pede ajuda antes de tentar o próximo passo fundamentado e não repete a mesma ação sem progresso.
- [ ] 8.3 Executar navegador controlado com modelo externo multimodal quando a verificação depender de imagem; verificar que o modelo recebe o frame real, raciocina sobre a expectativa e que as falhas são separadas de indisponibilidade de provider.
- [ ] 8.4 Executar avaliação de intervenção humana não solicitada durante planejamento e execução; verificar suspensão de ações concorrentes, invalidação de respostas antigas e retomada automática da mesma tarefa.
- [ ] 8.5 Entregar relatório com modelo/provider, configuração, resultados por cenário, ações repetidas, pedidos de ajuda, falsas conclusões, evidências e latência; reprovar qualquer falso sucesso, ajuda prematura ou loop sem progresso nos cenários obrigatórios.
- [ ] 8.6 Rodar testes Rust e TypeScript dos contratos/runtime/adaptadores alterados, `npm run typecheck`, `cargo test -p oyvyo-core -p oyvyo-agent-sidecar`, os smokes pertinentes e `openspec validate agent-proactive-task-completion --strict`; corrigir regressões antes de marcar a change pronta.


## Reconciliação com implementação — 2026-10-29

Revisão solicitada pelo usuário após auditoria da arquitetura. Marcação concluída significa implementação e cobertura determinística identificadas; não equivale a aceitação com modelos reais. Os demais critérios compostos permanecem pendentes quando só parte foi demonstrada.

| Tarefas reconciliadas | Evidência existente |
| --- | --- |
| 2.1, 7.2 | `src/core/browser_task_runtime.ts::assessCompletionProposal`, deduplicação por revisão/geração/fingerprint e teste `reconciles the original goal after a verified action and stops before repeating a successful search`; Rust `proactive_goal_assessment_can_complete_without_a_finish_proposal`. |
| 2.2, 6.2 | Validação de revisão, geração, fingerprint e citação em `browser_task_runtime.ts`, `rust_sidecar_client.ts` e `oyvyo-core/src/types.rs`; testes de orientação em voo, navegação durante avaliação e citação ausente na página. |
| 3.4 | Ledger e contadores acumulados no sidecar; testes `human_guidance_reopens_recovery_budget_without_erasing_attempt_history` e `keeps 'se vira' as guidance and does not revise the objective`. O orçamento por rodada pode reabrir; os contadores acumulados não são apagados. |
| 4.1 | Gates `effect-triage` e `completion-triage` em `browser_task_runtime.ts`; Laya escolhe caminho de evidência e não confirma pixels. Contratos de efeito/conclusão exigem evidência correlacionada. |
| 5.1, 5.2 | Integração de atividade humana em `main/tabs.ts`, `main/chat.ts` e runtime; teste `pauses for a human page intervention, reconciles it, and resumes the same task` e testes de invalidação em voo. |
| 7.1 | Fixture determinística `continues when a filled search field is not yet the requested delivery` em `browser_task_runtime.test.ts`. |

Pendências deliberadas:

- 1.2 e 2.3: estados e referências existem, mas o contrato completo de próximo requisito/ação e checkpoint precisa ser comprovado; não basta a presença de enums.
- 3.1–3.3 e 3.5: existem bloqueios de repetição de clique/SPA e recuperação, mas ainda falta comprovar o gate genérico ação/expectativa/estado material e sua justificativa de reexecução. O teste Rust `repeated_action_for_unchanged_observation_waits_for_help_instead_of_executing_again` não comprova toda a política desejada de diagnóstico antes de assistência.
- 4.2–4.4: transporte multimodal existe; resolução de capacidade efetiva por modelo e integração da autorização de screenshots remotos ainda exigem trabalho. `allowRemoteScreenshotAnalysis` não é consultado pelo caminho ativo de `runBrowserTask`.
- 5.4 e 6.1: eventos parciais existem; a trilha completa, redação e apresentação de todos os estados ainda precisam de verificação integrada.
- 7.3–7.5 e seção 8: testes parciais não substituem a matriz completa, variantes holdout ou sessões com modelos reais. Não foram concluídos nesta reconciliação.

Decisões confirmadas pelo usuário: DOM/acessibilidade/CDP são a fonte primária porque a abordagem vision-first apresentou demora e erros frequentes; visão fica sob demanda. Laya é permanente durante a vida do navegador quando instalado, independente de o painel estar aberto. Essa condição não torna instalação ou download automático uma exigência nova.
