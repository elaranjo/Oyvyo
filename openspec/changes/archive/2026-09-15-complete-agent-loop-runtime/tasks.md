## 1. Contratos e estado do runtime

- [x] 1.1 Definir os tipos públicos de estado do loop, fases, limites, eventos de progresso e resultado de ferramenta; verificar que `npm run typecheck` compila os contratos sem `any` novo.
- [x] 1.2 Definir o formato de `ToolResult`, evidências e estados `success`, `failed`, `inconclusive`, `denied` e `cancelled`; verificar testes unitários para serialização estável e associação comando-resultado.
- [x] 1.3 Implementar o estado de interação com objetivo, plano, rodada, comandos já executados, resultados recentes, cancelamento e deadline; verificar que o estado impede avanço após conclusão, cancelamento ou falha terminal.
- [x] 1.4 Adicionar limites configuráveis para rounds, retries, comandos por rodada, tempo total e contexto; verificar cenários de limite atingido sem executar comandos adicionais.

## 2. Contexto, observação e compactação

- [x] 2.1 Extrair a montagem de contexto de chat, página, Set-of-Marks, histórico e resultados em um componente único; verificar que a próxima decisão recebe objetivo, plano e estado visual atualizados.
- [x] 2.2 Adicionar estimador de tamanho/tokens e orçamento configurável antes de cada chamada ao modelo; verificar que o runtime detecta overflow antes de enviar o prompt.
- [x] 2.3 Implementar compactação por prioridade preservando mensagem atual, objetivo, plano, evidências recentes e falhas; verificar teste que excede o orçamento e mantém esses campos.
- [x] 2.4 Emitir evento de compactação e tratar falha de compactação como erro explícito; verificar que contexto truncado silenciosamente nunca é usado para executar uma ação.
- [x] 2.5 Invalidar e renovar Set-of-Marks após navegação, scroll, mudança de viewport ou ação que altere a página; verificar que ID antigo é rejeitado e provoca nova observação.

## 3. Permissões e segurança

- [x] 3.1 Implementar classificador determinístico de comandos em leitura, reversível, mutável e sensível, considerando domínio, destino e dados; verificar cobertura unitária para cada comando permitido.
- [x] 3.2 Implementar avaliação de política na ordem deny → allow → ask, com motivo e escopo registrados; verificar que uma negação sempre vence uma permissão conflitante e não chama o executor.
- [x] 3.3 Criar protocolo de solicitação de confirmação via IPC com correlation ID, ação, alvo, risco, comandos afetados e timeout; verificar teste de ida e volta entre processo principal e renderer.
- [x] 3.4 Implementar aprovação, rejeição, expiração e cancelamento idempotentes; verificar que somente aprovação explícita libera o executor e que decisões duplicadas não executam duas vezes.
- [x] 3.5 Integrar a política ao caminho de execução do agente antes da fila; verificar que comandos negados retornam `denied`, alimentam o modelo e não produzem efeitos CDP/HID.

## 4. Execução, concorrência e verificação

- [x] 4.1 Estender o executor para retornar `ToolResult` com timestamps, erro, tentativa e evidência; verificar que falhas do executor não são convertidas em sucesso global.
- [x] 4.2 Separar comandos de leitura independentes de comandos mutáveis/dependentes e implementar pool limitado a 10 leituras; verificar teste que demonstra sobreposição de leituras e limite máximo de concorrência.
- [x] 4.3 Manter escritas e sequências dependentes seriais, preservando ordem e invalidando contexto quando necessário; verificar teste de ordem com navegação, digitação e clique.
- [x] 4.4 Fortalecer verificadores por tipo de comando e introduzir estado `inconclusive` para evidência insuficiente; verificar que mutação DOM genérica não confirma sozinha uma ação que exige critério específico.
- [x] 4.5 Corrigir `handleChatInput` para refletir `interaction.success` e estados abortados/negados no retorno IPC; verificar teste de contrato para sucesso e falha.
- [x] 4.6 Preservar `checkCDP` como leitura sem efeitos e manter Set-of-Marks como único targeting canônico; verificar testes contra selector, coordenada inventada e ID obsoleto.

## 5. Modelo, streaming e continuação

- [x] 5.1 Evoluir `ModelClient` com streaming opcional de eventos e evento final, mantendo compatibilidade com providers não-streaming; verificar typecheck e testes de cada backend.
- [x] 5.2 Consumir chunks somente como progresso e validar schema completo antes de parsear/autorizar comandos; verificar que JSON parcial nunca chega ao executor.
- [x] 5.3 Reestruturar `runAssistantInteraction` para usar o runtime nas fases decisão → autorização → execução → observação → continuação; verificar cenários de plano multi-step, retry, repetição e no-op.
- [x] 5.4 Alimentar a chamada seguinte com `ToolResult`, evidências e estado visual recém-observado; verificar teste em que uma falha muda o comando da rodada seguinte.
- [x] 5.5 Preservar abortamento por loop, limite, provider inválido, parsing inválido e perda de CDP; verificar que cada caso retorna estado terminal e não falso sucesso.

## 6. UI, integração e rollout

- [x] 6.1 Conectar eventos do runtime ao IPC e ao painel de chat; verificar visualmente/por teste que aparecem fases, comandos, retries, resultados, compactação e conclusão.
- [x] 6.2 Adicionar UI de confirmação com ação, alvo, risco e opções aprovar/rejeitar; verificar fluxo de aprovação, rejeição e expiração sem bloquear interações futuras.
- [x] 6.3 Corrigir a renderização do passo atual para respeitar índice 1-based do contrato do runtime; verificar que o passo ativo coincide com `currentStep` em planos multi-step.
- [x] 6.4 Adicionar testes de integração para autorização, concorrência, remarcação, verificação, contexto e cancelamento usando o browser harness; verificar com `npm test -- --run`.
- [x] 6.5 Atualizar documentação e configurações de rollout, incluindo limites padrão, política inicial conservadora e flag de compatibilidade; verificar que o caminho legado pode ser desativado e reativado sem perda de dados.
- [x] 6.6 Executar validação final do change e da implementação com `openspec validate --change "complete-agent-loop-runtime" --strict`, `npm run typecheck` e `npm test -- --run`.
