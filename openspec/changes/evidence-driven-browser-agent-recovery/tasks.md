## 1. Consolidar a propriedade do fluxo

- [x] 1.1 Rastrear o caminho de produção do chat ao runtime, sidecar, execução de navegador, verificação, ajuda e conclusão; registrar arquivos e donos atuais em uma matriz de integração revisável.
- [x] 1.2 Mapear requisitos e tarefas concluídas/pendentes de `unify-agent-verification-and-recovery` e `agent-proactive-task-completion` para esta change; marcar o que será reaproveitado, adaptado ou substituído e verificar que não resta requisito com dois donos.
- [x] 1.3 Desenhar a tabela de transições autoritativas do runtime para ativo, verificação, investigação, recuperação, escalonamento, assistência, suspensão, retomada, conclusão, falha e cancelamento; validar em revisão que planejador, UI e adaptadores não decidem estado final.
- [x] 1.4 Capturar testes de regressão atuais do caminho real de execução e registrar a baseline antes de integrar mudanças; verificar que os cenários existentes passam sem alterar comportamento alheio à tarefa.

## 2. Contratos e checkpoint da tarefa

- [x] 2.1 Definir no estado da tarefa objetivo/revisão, aba/perfil, geração de observação, expectativa, resultado operacional, avaliação de efeito, tentativas/hipóteses, orçamento, escalonamento e intervenção; validar serialização e transições com testes Rust.
- [x] 2.2 Evoluir os contratos Rust/TypeScript para expectativa, resultado, evidência referenciada, impacto e estados `complete`, `pending` e `uncertain`; verificar round-trip e rejeição de campos inconsistentes nos testes de contrato.
- [x] 2.3 Correlacionar tarefa, aba, geração, tentativa e avaliação; testar que resposta atrasada, aba diferente ou revisão de objetivo antiga não altera o checkpoint atual.
- [x] 2.4 Negociar a capacidade nova de forma aditiva com sidecar legado; executar testes com campos opcionais ausentes e confirmar que incompatibilidade resulta em estado explícito, sem falso sucesso.
- [x] 2.5 Definir limites de dimensão, bytes, timeout e quantidade de tentativas para observações e inferências; testar valores inválidos, payload excedente, cancelamento e liberação dos buffers.
- [x] 2.6 Emitir eventos ordenados e correlacionados para cada transição; verificar que estados finais, espera, assistência e suspensão liberam IPC/WebSocket e o bloqueio interativo da UI.

## 3. Verificar efeito e impacto

- [x] 3.1 Fazer o planejamento associar cada ação a uma expectativa observável ligada ao objetivo, distinta do comando enviado; testar rejeição de expectativa tautológica ou ausente.
- [x] 3.2 Separar estado operacional da ferramenta, observação posterior, efeito esperado e impacto no objetivo no runtime e nos eventos; verificar com testes que execução bem-sucedida sem efeito confirmado não avança passo dependente.
- [x] 3.3 Implementar classificações para efeito confirmado, ausente, contraditório e incerto, incluindo mudança irrelevante, erro visível e efeito parcial apesar de erro operacional; cobrir a matriz com fixtures genéricas.
- [x] 3.4 Capturar nova evidência após mudanças relevantes com e sem navegação, invalidando grounding anterior incompatível; testar SPA, navegação, mudança de componente e ausência de alteração sem usar condições por domínio.
- [x] 3.5 Conectar Laya como triagem consultiva da necessidade de avaliação adicional, mantendo o contrato separado da confirmação de efeito; testar que nenhuma resposta Laya isolada conclui passo ou tarefa.
- [x] 3.6 Encaminhar screenshot original e contexto da expectativa ao modelo de raciocínio visual efetivamente configurado quando DOM/estado textual não bastarem; testar que o avaliador recebe a imagem da geração e aba corretas.
- [x] 3.7 Manter ShowUI e grounding local como apoio a localização/ação, nunca como confirmação visual; testar que descrição ou coordenada auxiliar não pode promover avaliação incerta a sucesso.
- [x] 3.8 Remover/limitar imagens transitórias após avaliação e impedir base64, páginas ou frames brutos em logs e memória; inspecionar eventos e registros produzidos pelos testes.

## 4. Reconciliar a entrega com o objetivo

- [x] 4.1 Implementar avaliação estruturada do objetivo original que retorne `complete`, `pending` com próximo passo fundamentado ou `uncertain` com investigação necessária; validar parsing e evidências citadas.
- [x] 4.2 Acionar reconciliação depois de efeitos verificados e transições relevantes, independentemente de o planejador propor `finish`; testar que uma tarefa pode terminar sem rodada redundante de conclusão.
- [x] 4.3 Exigir evidência atual da entrega completa antes de marcar sucesso; testar que URL nova, DOM alterado, clique despachado e resposta `finish` sem suporte permanecem inconclusivos.
- [x] 4.4 Retornar tarefas pendentes ao planejamento com próximo passo ancorado na observação atual; testar que resultados intermediários mantêm a tarefa ativa quando o pedido ainda exige trabalho.
- [x] 4.5 Enviar estados incertos para uma investigação diferente ou escalonamento aplicável, em vez de encerrar ou perguntar ao usuário; cobrir saídas locais vazias, inválidas e sem próximo passo.
- [x] 4.6 Criar fixture genérica de interação em múltiplas etapas que separa alteração de campo, operação subsequente e entrega observável; demonstrar que o runtime executa a etapa faltante sem regra codificada por site/widget.

## 5. Diagnosticar tentativas e aprender com elas

- [x] 5.1 Registrar para cada tentativa a hipótese, ação proposta, expectativa, resultado operacional, observação, avaliação, estratégia e motivo de encerramento; testar reconstrução completa de uma tarefa no ledger.
- [x] 5.2 Detectar repetição da mesma ação/hipótese sobre evidência materialmente inalterada antes da execução; verificar que a proposta é bloqueada e encaminhada para diagnóstico, sem pedido imediato de ajuda.
- [x] 5.3 Permitir nova tentativa equivalente quando estado ou condição relevante mudou ou existe justificativa verificável; testar sucesso e falha sem bloquear a operação para sempre.
- [x] 5.4 Construir o contexto de recuperação com a tentativa anterior e o ponto de falha, exigindo uma observação ou plano fundamentado antes da próxima ação; testar que a decisão seguinte não recebe apenas a mensagem original.
- [x] 5.5 Integrar experiência entre tarefas apenas como memória sanitizada com proveniência e resultado verificado; verificar que hipótese não vira regra universal e que dados brutos de página/formulário/imagem não persistem.

## 6. Escalonar para modelo adequado

- [x] 6.1 Resolver capacidades do modelo selecionado a partir do contrato/configuração e disponibilidade efetivos, sem inferir visão ou raciocínio do nome do provider; testar modelo textual, multimodal e provider indisponível.
- [x] 6.2 Usar raciocínio local como primeira avaliação quando apropriado e manter Laya limitado à triagem; testar contrato e trilha que identificam qual papel produziu cada decisão.
- [x] 6.3 Escalar saída inválida, falha de inferência, incerteza sem investigação útil ou ausência de próximo passo ao modelo maior configurado antes de ajuda; testar cada gatilho e provar que a mesma tarefa continua ativa.
- [x] 6.4 Passar ao avaliador escalado objetivo original, expectativa, observações atuais, tentativas, hipóteses e estado de impacto; testar correlação de checkpoint e descarte de resposta atrasada.
- [x] 6.5 Se a decisão depender da imagem, enviar a imagem original junto ao mesmo checkpoint a um modelo com entrada visual e raciocínio efetivos; usar servidor mock para inspecionar payload, proveniência e limites sem depender de rede real.
- [x] 6.6 Completar ou adaptar os adaptadores multimodais configurados (incluindo Ollama, Anthropic e Gemini quando suportados) para transportar imagem e resposta tipada; testar payload, autenticação, cancelamento e resposta inválida por contrato de provider.
- [x] 6.7 Classificar falhas de transporte, autenticação, capacidade, timeout e parsing para a política central, com retry limitado apenas a falhas transitórias; testar que falhas permanentes não criam loop.
- [x] 6.8 Impedir que falha/ausência de modelo visual seja rebaixada silenciosamente a confirmação textual de screenshot; testar o estado incerto e a rota de recuperação.

## 7. Centralizar assistência e limites

- [x] 7.1 Localizar todo caminho ativo que mostra ou emite pedido de ajuda e encaminhá-lo à decisão central do runtime; verificar por teste que adaptadores e planejadores não emitem ajuda diretamente.
- [x] 7.2 Implementar elegibilidade com bloqueio, evidências, tentativas, escalonamentos e contribuição humana esperada; testar necessidade exclusivamente humana e rejeição quando resta ação/observação segura.
- [x] 7.3 Fazer limite suave provocar diagnóstico/escalonamento e teto global preservar checkpoint; testar que nenhum limite declara sucesso, orientação humana renova orçamento global ou apaga contadores históricos, e tarefa incompleta nunca é abandonada sem estado explícito. Uma orientação pode iniciar nova rodada limitada de recuperação.
- [x] 7.4 Quando não houver próximo passo seguro e contribuição do usuário puder destravar, pedir ajuda com pergunta concreta e resumo verificável das tentativas; testar que baixa confiança isolada não dispara a mensagem.
- [x] 7.5 Apresentar estado incompleto e retomável quando uma política operacional impedir continuação, mantendo a tarefa acessível; verificar distinção visível entre suspensão, assistência, cancelamento, falha e conclusão.

## 8. Intervenção e retomada automática

- [x] 8.1 Instrumentar eventos de atividade com origem agente, usuário ou desconhecida durante toda a tarefa, mesmo sem ajuda pendente; testar atribuição e eventos concorrentes.
- [x] 8.2 Pausar novas mutações do agente na intervenção humana e invalidar planos/avaliações incompatíveis; testar que não há disputa de foco ou ação atrasada concorrente.
- [x] 8.3 Aguardar estabilização limitada, reobservar e reconciliar a página depois da intervenção; testar página dinâmica sem espera infinita.
- [x] 8.4 Retomar automaticamente a mesma identidade de tarefa, objetivo e orçamento depois que a atividade humana cessar; testar sem pedido anterior de ajuda e sem nova mensagem de retomada.
- [x] 8.5 Preservar orientação do usuário como nova evidência/instrução sem trocar identidade, ledger, checkpoint ou orçamento global, atualizando revisão somente se o objetivo mudar; permitir reset apenas dos contadores da rodada limitada de recuperação, mantendo os contadores históricos cumulativos. Testar continuação e alteração real do objetivo.

## 9. Ligar integração e privacidade

- [x] 9.1 Integrar contratos e decisões ao caminho real de `src/main/chat.ts` e do runtime do navegador, removendo decisões concorrentes; verificar por teste de integração que uma solicitação real percorre execução, avaliação, reconciliação e recuperação.
- [x] 9.2 Atualizar cliente do sidecar, eventos e tipos compartilhados para verificação, escalonamento, intervenção e estado retomável; executar testes de contrato entre Rust e TypeScript.
- [x] 9.3 Atualizar UI e traduções para progresso, avaliação incerta, investigação, escalonamento, assistência e suspensão; verificar que nenhuma mensagem anuncia sucesso antes da reconciliação.
- [x] 9.4 Emitir trilha sanitizada correlacionando objetivo, ação, expectativa, evidência, resultado, decisão e tentativa; verificar que a sequência é auditável sem registrar texto de página, consulta, formulário ou screenshot bruto.
- [x] 9.5 Garantir que chamadas externas utilizem somente o modelo e destino configurados e a política de dados existente; testar com mocks que não ocorre envio externo implícito nem payload além do necessário.

## 10. Aceitação integrada e liberação

- [x] 10.1 Criar matriz requisito → cenário → teste/avaliação cobrindo todas as specs e transições, incluindo limites, providers ausentes, stale evidence e retomada; verificar que nenhum requisito normativo fica sem evidência de validação.
- [x] 10.2 Criar fixtures determinísticas para operação parcial, efeito ausente/desfeito, mudança irrelevante, erro visível, navegação inesperada e página não padronizada; comprovar conclusão somente após entrega e ausência de regras por site/widget.
- [x] 10.3 Testar sequência sem progresso, diagnóstico com novo plano e repetição justificada por condição alterada; exigir que nenhuma execução repita a mesma hipótese diante da mesma evidência sem justificativa.
- [x] 10.4 Testar escalonamento local→externo textual e visual, provider ausente, imagem inválida, autenticação, timeout e resposta atrasada; comprovar que avaliação falha explicitamente e tarefa permanece recuperável.
- [x] 10.5 Testar intervenção humana não solicitada, mudança durante inferência, orientação de chat, troca de aba, cancelamento e falha transitória de conexão; comprovar pausa e retomada da mesma tarefa ou estado terminal apropriado.
- [x] 10.6 Executar `npm run typecheck`, testes Vitest afetados e `cargo test -p oyvyo-core -p oyvyo-agent-sidecar`; registrar resultados e corrigir regressões antes de avaliações de modelo.
- [x] 10.7 Executar `npm run smoke:sidecar`, `npm run smoke:showui` e `npm run smoke:browser`; verificar que processo iniciado ou ferramenta despachada nunca contam sozinhos como conclusão.
- [x] 10.8 Avaliar com modelos locais reais em páginas controladas e variantes holdout sem padrões semânticos, medindo continuação após tentativa parcial, efeito confirmado, falso sucesso, repetição, ajuda prematura e retomada. Se o par de modelos não resolver um holdout, registrar essa limitação e exigir estado incompleto, retomável e sem falso sucesso.
- [x] 10.9 Quando houver modelo externo configurado e avaliação autorizada, testar escalonamento textual/visual em fixture sem dados pessoais e confirmar destino, modelo, imagem recebida e decisão produzida; manter o cenário pendente se a configuração não existir.
- [x] 10.10 Entregar relatório por cenário com modelo/configuração, evidência e métricas; repetir ao menos três vezes cada cenário crítico de entrega e exigir zero falso sucesso, pedido prematuro de ajuda e loop ilimitado. Repetir holdouts de capacidade e registrar falhas limitadas explicitamente, sem tratá-las como entrega.
- [x] 10.11 Habilitar o fluxo integrado por padrão somente após os gates, documentar diagnóstico e rollback preservando checkpoints e executar `openspec validate evidence-driven-browser-agent-recovery --strict`.
