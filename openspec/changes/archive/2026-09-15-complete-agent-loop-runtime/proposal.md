## Why

O navegador já executa planos iterativos, mas o loop atual não possui alguns controles necessários para ser um runtime de agente confiável: autorização antes de ações sensíveis, resultados estruturados para a próxima decisão, progresso incremental, compactação de contexto e execução concorrente segura. Isso causa falso sucesso, latência desnecessária e risco de o modelo repetir ou executar ações sem uma decisão explícita de permissão.

## What Changes

- Introduzir um runtime de loop explícito com fases de contexto, decisão, validação, autorização, execução, observação e continuação.
- Adicionar classificação de comandos por risco e uma política de permissões com regras de negação, regras de permissão e solicitação ao usuário para ações não decididas.
- Separar comandos de leitura de comandos mutáveis e executar leituras independentes em paralelo, mantendo escritas e ações dependentes em série.
- Emitir eventos de progresso por comando e por rodada, incluindo início, resultado, verificação, retry, pausa por permissão e conclusão.
- Devolver resultados de ferramentas e evidências de verificação ao próximo turno do modelo em formato estruturado.
- Adicionar orçamento de tokens, compactação/resumo de histórico e limites de segurança para rodadas, retries, comandos e tempo total.
- Fortalecer a verificação pós-ação e corrigir o contrato de sucesso retornado pela entrada de chat.
- Manter Set-of-Marks como estratégia canônica de targeting, invalidando IDs após mudanças de página/viewport.

## Capabilities

### New Capabilities

- `agent-loop-runtime`: Contrato do ciclo de decisão, execução, observação, continuação, eventos, limites e compactação de contexto.
- `agent-permissions`: Classificação de risco, regras de autorização, confirmação do usuário e comportamento de pausa/negação.

### Modified Capabilities

- `openspec/specs/action-execution`: A execução passa a distinguir leituras e escritas, exigir autorização aplicável, retornar resultados verificáveis e preservar a estratégia canônica de targeting.
- `openspec/specs/model-backends`: O contrato de geração passa a suportar eventos de streaming/progresso consumíveis pelo runtime sem expor respostas parciais inválidas como comandos.

## Impact

- Afeta `src/ai/assistant_response.ts`, `src/main/chat.ts`, `src/agents/action_agent.ts`, `src/agents/action_queue.ts`, `src/ai/visual_perception.ts` e os clientes de modelo.
- Adiciona um serviço/contrato de permissões e eventos entre o processo principal e a UI via IPC.
- Exige ajustes no painel de chat para mostrar progresso, solicitações de confirmação, evidências e estado de compactação.
- Exige novos testes unitários, de integração e de fluxo completo para autorização, concorrência, retries, contexto e abortamento.
- Não altera a estratégia pública de Set-of-Marks nem permite que seletores CSS voltem a ser o caminho canônico de clique.
