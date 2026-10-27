## Why

O agente hoje delega percepção visual ao Qwen2-VL e planejamento ao modelo controlador, mas ainda usa o modelo maior para decisões curtas e repetitivas como selecionar uma ação candidata, decidir se deve observar novamente e escolher entre retry, recuperação ou encerramento. Uma camada local de decisão tipada pode reduzir latência e custo dessas bifurcações, além de tornar confiança, fallback e comportamento de loop explicitamente observáveis, sem substituir nem alterar os modelos atuais.

## What Changes

- Adicionar Laya como modelo local opcional de decisão tipada, separado do contrato generativo `ModelClient`.
- Introduzir um `DecisionClient` e um gate de decisão que recebem estado textual compacto, perguntas fechadas e opções candidatas, retornando escolha, probabilidades e confiança.
- Integrar o gate em pontos delimitados do loop: seleção entre ações já propostas pelo controlador, decisão pós-observação (`continue`, `retry`, `recover`, `ask`, `complete`) e detecção de baixa confiança/repetição.
- Preservar integralmente o modelo controlador atual para planejamento, linguagem e criação de ações candidatas, e o Qwen2-VL atual para percepção e verificação visual.
- Tornar a integração opt-in e fail-open para o comportamento atual: indisponibilidade, timeout, resposta inválida ou baixa confiança do Laya devolvem a decisão ao fluxo existente sem interromper a tarefa.
- Manter autorização e classificação de risco determinísticas fora do Laya; o modelo de decisão não pode aprovar ações sensíveis nem contornar confirmação do usuário.
- Adicionar configuração, diagnóstico, telemetria local não sensível e testes de contrato, integração, fallback e regressão.

## Capabilities

### New Capabilities

- `typed-decision-model`: Execução local opcional do Laya, contrato de decisões tipadas, controle de confiança, lifecycle, configuração, diagnóstico e fallback.

### Modified Capabilities

- `agent-loop-runtime`: O loop passa a poder consultar um gate de decisão tipada em bifurcações delimitadas, preservando o planejador atual, evidências, limites, autorização e o comportamento legado quando o gate não puder decidir.

## Impact

- Afeta principalmente `src/ai`, `src/agents`, bootstrap/configurações do processo principal, IPC/preload e a área de modelos nas configurações.
- Introduz artefatos e runtime local do Laya, cuja forma de distribuição deverá ser isolada atrás de um adaptador para não acoplar o loop a Python, ONNX ou outro mecanismo específico.
- Não altera os pesos, prompts ou responsabilidades do modelo controlador e do Qwen2-VL, nem substitui `ModelClient` para provedores generativos.
- Exige novos testes unitários e de integração para decisões tipadas, thresholds, timeout, indisponibilidade, respostas inválidas, baixa confiança e equivalência do fallback com o fluxo atual.
