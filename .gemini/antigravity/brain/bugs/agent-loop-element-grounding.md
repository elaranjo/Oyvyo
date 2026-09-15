# Diagnóstico: grounding incorreto do elemento e falso avanço do loop

## Sintoma

Ao executar uma tarefa de múltiplas etapas, o agente permanecia na mesma página e repetia a tentativa até abortar. No caso reproduzido, o modelo escolheu o ID visual de um botão de submissão para digitar texto.

## Causa raiz

O contrato entre percepção, modelo e execução era incompleto. A percepção expunha apenas a tag e o texto do elemento, enquanto a execução tratava qualquer `<input>` como editável. Assim, um `input type="submit"` podia ser escolhido como campo de texto e o runtime tentava compensar a seleção errada focando outro elemento, sem informar o erro ao modelo.

Havia ainda duas falhas sistêmicas:

- o fallback sem ID procurava automaticamente um campo, inclusive por heurísticas específicas de busca, substituindo a decisão do modelo;
- expressões enviadas ao Chromium continham asserções TypeScript (`as ...`) dentro de strings JavaScript. A avaliação falhava no CDP e a verificação podia interpretar a ação como sucesso sem evidência.

## Correção

- A marcação visual agora inclui tipo de input, papel, rótulo, nome, placeholder, estado disabled e editabilidade.
- O contexto inicial e o contexto de continuação enviam esses atributos ao modelo.
- A execução valida o ID e a semântica escolhida; não troca um elemento inválido por outro silenciosamente.
- IDs inexistentes, elementos desabilitados e ações sem alvo compatível falham explicitamente e retornam ao retry com observação reanalisada e marks renovados.
- Removidos os fallbacks específicos de busca; sem ID, texto só é digitado se já houver foco editável.
- `selectOption` usa somente o elemento select focado, sem consultar arbitrariamente o primeiro `<select>` da página.
- A verificação de submit/clique distingue sucesso confirmado de estado inconclusivo e não mascara falhas do CDP.
- As expressões CDP foram convertidas para JavaScript válido.

## Prevenção

Os testes de regressão cobrem o ID de submit usado como campo de texto, ID visual obsoleto, ausência de foco editável, seleção sem select focado e avanço do plano. Mudanças futuras no contrato de percepção devem preservar a regra: o modelo escolhe com base na observação; o runtime valida e executa exatamente essa escolha ou devolve uma falha explícita.

## Verificação

- `npm run typecheck`
- `npm test` — 129 testes passando
- `npm run build`
- `openspec validate --changes fix-agent-loop-step-progression --strict`

## Arquivos principais

- `src/ai/visual_perception.ts`
- `src/ai/local_models.ts`
- `src/ai/assistant_response.ts`
- `src/agents/action_agent.ts`
- `src/ai/human_interaction.ts`
- `src/main/chat.ts`
- `src/tests/action_agent.test.ts`
