## Why

Em uma solicitação multi-etapas, o agente executa a submissão da busca, mas não reconcilia de forma confiável o resultado observado com o passo concluído. O modelo recebe contexto que ainda permite repetir o passo 1 e o loop encerra após duas tentativas, sem abrir o terceiro resultado nem produzir o resumo solicitado.

## What Changes

- Registrar explicitamente a conclusão de cada passo com base no comando executado e na evidência observada.
- Separar o contador de retry de uma nova decisão de passo, evitando recomeçar o mesmo passo após uma submissão confirmada.
- Rejeitar planos do modelo que repitam um passo concluído e solicitar somente o próximo passo pendente.
- Melhorar a observação pós-submit para reconhecer navegação, atualização SPA e mudança de conteúdo da busca.
- Expor no progresso a causa de repetição, passo concluído e próximo passo esperado.
- Adicionar testes de regressão para busca → terceiro resultado → resumo, incluindo IDs visuais renovados.

## Capabilities

### New Capabilities

- `step-progression`: Reconciliação determinística de passos, evidências e transições no loop multi-etapas.

### Modified Capabilities

- `agent-loop-runtime`: O runtime deve avançar o plano a partir de resultados verificados e tratar repetição como erro recuperável antes de abortar.
- `action-execution`: A verificação de submissão e a renovação de Set-of-Marks devem fornecer evidência suficiente para a próxima etapa.

## Impact

- `src/ai/assistant_response.ts`: estado de passos, retries, prompts de continuação e verificação pós-execução.
- `src/agents/agent_loop_runtime.ts`: eventos e contratos de transição de passo.
- `src/ai/visual_perception.ts` e `src/agents/action_agent.ts`: observação e targeting após mudança de página.
- Testes unitários e de integração do browser harness.
