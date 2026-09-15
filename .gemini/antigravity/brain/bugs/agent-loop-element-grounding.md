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

## Incidente adicional: `clickId` fora da observação atual

### Evidência

Após a busca, o log registrou `PageUnderstanding` com 134 elementos e
`VisualPerception` com marcadores executáveis de 1 a 62. Mesmo assim, o
controlador retornou `{"type":"clickId","data":{"id":88}}` e o
`ActionAgent` rejeitou corretamente o comando porque o marcador 88 não
existia na observação vigente.

### Causa raiz

O contexto textual apresentava os elementos semânticos como `ref 1` até
`ref 134`. Esses números pertenciam a outra camada e não eram alvos de ação,
mas compartilhavam a mesma aparência numérica dos marcadores Set-of-Marks.
Além disso, a resposta estruturada do modelo visual descartava o texto real
do elemento e mantinha esse campo apenas como o número do marcador, reduzindo
a capacidade do controlador de relacionar o alvo visual ao conteúdo da página.

### Correção

- referências semânticas do `PageUnderstanding` não exibem mais índices
  numéricos nem são descritas como `clickId`;
- `VisionAnalysisResult` preserva `id` numérico do marcador e o texto real do
  elemento separadamente;
- o contexto do controlador lista todos os marcadores atuais como `marker N`,
  acompanhados de texto e atributos semânticos;
- a descrição livre do VLM não é usada como fonte de IDs executáveis;
- a regressão cobre a escolha de `88` após uma falha e confirma a recuperação
  com o marcador atual `3`.

### Verificação adicional

- `npm run typecheck`
- testes direcionados de assistant response, local models, page understanding
  e visual perception: 29 testes passando
