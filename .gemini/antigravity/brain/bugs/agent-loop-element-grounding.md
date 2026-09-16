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

## Incidente adicional: controle de composição visível não escolhido

### Evidência

No feed do LinkedIn, o botão visual "Start a post" estava visível no topo da
timeline, mas o agente respondeu que o modal de postagem não estava aberto ou
que o botão de publicar não estava visível. Isso indica que a página foi lida
como texto geral, mas o alvo de ação não chegou ao controlador com semântica
suficiente para ser escolhido como controle de composição.

### Causa raiz

O extrator priorizava `innerText/textContent` e não montava um nome acessível
completo usando `aria-label`, `aria-labelledby`, `title`, `placeholder` e
valor. Além disso, a lista de alvos executáveis informava apenas tipo/texto do
elemento, sem um sinal de intenção que ajude o modelo a relacionar pedidos em
português como "escreva um post" com controles em inglês como "Start a post".

### Correção

- `PageUnderstanding` e `VisualPerception` agora calculam texto acessível do
  elemento antes de serializar o contexto.
- Controles que indicam criação/escrita de post ou artigo recebem
  `intent=compose-content`.
- O `intent` é enviado tanto no contexto semântico quanto na lista de
  marcadores executáveis.
- A estrutura de `VisionAnalysisResult` preserva essa dica para as iterações
  seguintes do agent loop.

### Verificação adicional

- `npm run typecheck`
- testes direcionados de assistant response, local models, page understanding
  e visual perception: 31 testes passando

## Incidente adicional: modal aberto, mas marcadores e escrita focados no fundo

### Evidência

No LinkedIn, após clicar em "Start a post", o modal de criação abriu
corretamente. A tela mostrava o campo "What do you want to talk about?", mas
os marcadores continuavam apontando para controles da timeline atrás do modal.
Em seguida, o runtime falhou com `[ActionAgent] No editable element available
for text input`.

### Causa raiz

A percepção coletava todos os controles visíveis do documento mesmo quando um
modal/top-layer passava a ser a superfície ativa. Isso misturava controles do
fundo com o diálogo e deixava o modelo sem um alvo editável correto. Além
disso, a ação de texto sem ID dependia exclusivamente do foco atual; se o
clique no editor contenteditable não focasse perfeitamente, o runtime abortava
em vez de recuperar o campo editável visível no modal.

### Correção

- `VisualPerception` detecta diálogos, `aria-modal`, `alertdialog` e painéis
  modais proeminentes. Quando existe modal ativo, os marcadores são coletados
  somente dentro dele.
- A camada de marcadores do modal usa posicionamento fixo preso ao viewport
  dentro do próprio modal, evitando ficar atrás do top-layer.
- `PageUnderstanding` aplica o mesmo escopo modal para blocos e elementos
  interativos, para que o contexto semântico reflita a superfície realmente
  acionável.
- Elementos `[contenteditable]` são tratados genericamente, não apenas
  `[contenteditable="true"]`.
- `ActionAgent.ensureEditableFocus` recupera foco procurando o melhor campo
  editável visível, preferindo o modal ativo, antes de falhar sem ID.

### Verificação adicional

- `npm run typecheck`
- testes direcionados de visual perception, action agent, page understanding e
  human interaction: 38 testes passando

## Incidente adicional: editor rico aberto, mas `activeElement` não prova foco

### Evidência

No LinkedIn, o modal de composição estava visivelmente aberto e o placeholder
"What do you want to talk about?" aparecia na tela. Mesmo assim,
`replaceText` falhava com `[ActionAgent] No editable element available for
text input`.

### Causa raiz

O runtime encontrava ou podia encontrar uma área de composição visível, mas
exigia que após o clique `document.activeElement` fosse um `input`,
`textarea`, `contenteditable` ou `role=textbox`. Editores ricos podem manter o
foco/seleção internamente sem expor o nó esperado como `activeElement`. A
checagem era uma confirmação fraca e bloqueava a etapa correta.

### Correção

- Quando o detector encontra uma superfície de composição de alta confiança,
  o `ActionAgent` clica nela e segue para a inserção de texto sem exigir que
  `activeElement` prove editabilidade.
- `HumanInteraction.typeText` usa `Input.insertText` para textos com mais de
  um caractere, exercitando o pipeline real de input/seleção do navegador.
- O detector de superfície de composição agora pontua também áreas grandes em
  modal, `data-placeholder`, `aria-placeholder`, papel semântico e texto como
  "want to talk".
- Se o foco comum ainda falhar, o `ActionAgent` tenta uma inserção direta em
  editores ricos, procurando `contenteditable`, `role=textbox`, `.ql-editor`,
  `.ProseMirror`, placeholders visíveis e wrappers de composição. O sucesso é
  aceito somente quando a avaliação retorna `true` explicitamente.
- A detecção de foco e inserção direta agora usa `document.elementFromPoint`
  para rejeitar candidatos cobertos por modal/overlay. Um editável da página
  de fundo não pode receber texto enquanto não for o elemento no topo visual.
- Placeholders de composição visíveis, como "What do you want to talk about?",
  são priorizados antes de qualquer outro `contenteditable` encontrado no
  documento.
- O loop reanalisa a página após ações, mas essa reanálise não garante que o
  executor consiga transformar o modal em foco editável. Por isso foi adicionado
  um fallback final de geometria visual do composer: quando foco comum e
  inserção direta por DOM falham, o runtime clica na superfície provável de
  composição do painel modal e insere texto via CDP `Input.insertText`.

### Verificação adicional

- `npm run typecheck`
- testes direcionados de action agent e human interaction: 29 testes passando
- `npm run build`

## Incidente adicional: modal abre/fecha e o runtime conclui que não abriu

### Evidência

Na execução de 2026-09-15, o log mostrou o plano para abrir o editor de post e
inserir texto. O runtime executou `clickId` no ID 30 em `(824, 167)` e depois
tentou `replaceText`. Em seguida, a inserção de texto caiu no fallback
geométrico com `composer-placeholder` em `(202.56, 504)`. A UI terminou com o
modal fechado e a resposta "Parece que o editor de post não abriu".

### Causa raiz

Havia duas falhas silenciosas nos scripts injetados pelo `ActionAgent`:

- `ensureEditableFocus()` declarava `const isTopmost` duas vezes no mesmo
  escopo do script avaliado na página. Isso torna o script inválido e faz a
  recuperação de foco falhar antes de encontrar o editor.
- `insertIntoRichEditor()` usava `isTopmost(el)`, mas esse helper não estava
  definido no script de inserção direta. Isso gerava `ReferenceError` e fazia
  a inserção direta falhar.

Depois dessas falhas, o runtime caía no fallback geométrico. Esse fallback
ainda tinha uma heurística ampla demais: textos genéricos contendo "post"
eram aceitos como superfície de composição. Em páginas como LinkedIn, isso
podia capturar itens como "Post impressions" ou conteúdo de fundo, causando
cliques fora do editor/modal e levando o agente a abrir/fechar ou desviar do
modal correto.

### Correção

- Removida a declaração duplicada de `isTopmost` no script de
  `ensureEditableFocus()`.
- Adicionada a definição de `isTopmost` ao script de `insertIntoRichEditor()`.
- A inserção direta agora só aceita candidato que continue sendo editável,
  visível e topmost depois de resolver placeholder/wrapper/ancestral.
- A heurística de placeholder foi estreitada: "post" genérico não é mais
  evidência suficiente para inserir texto. O runtime exige sinais de editor
  como "What do you want to talk about", "compose", "comment", "message",
  "reply", "escrev", "digite", "texto" ou contexto modal com texto de
  composição.
- O fallback geométrico de painel modal agora exige texto de composição no
  painel e valida que o ponto de clique é topmost antes de clicar.

### Prevenção

- Scripts injetados via `browserManager.evaluate()` devem ter teste que
  verifique helpers usados no próprio script, especialmente quando o fallback
  fica em `catch { return false }`.
- Heurísticas de texto para ação de escrita não devem tratar palavras
  genéricas como "post" isoladamente como campo editável.
- Fallbacks geométricos precisam ser conservadores: se não há evidência forte
  de editor/modal no topo visual, devem falhar em vez de clicar em uma região
  provável.

### Verificação adicional

- `npm run typecheck`
- `npm test -- --run src/tests/action_agent.test.ts src/tests/human_interaction.test.ts`
- `npm test -- --run src/tests/assistant_response.test.ts src/tests/action_agent.test.ts src/tests/human_interaction.test.ts`
- `npm run build`

## Refatoração Universal: Paradigma Puro de Mouse e Teclado Visual

### Causa raiz anterior

Tentativas de contornar problemas específicos de frameworks (como React, Quill, Draft.js) através de injeções diretas em `textContent`, scripts de heurística de texto ("what do you want to talk about", "post", "publicaç") e fallbacks geométricos específicos causavam fragilidade e quebravam o estado interno dos componentes. Além disso, cortes arbitrários de 500 caracteres em snapshots de verificação geravam falsos erros em textos longos.

### Solução Universal

1. **Mouse Virtual Nativo**:
   - Resolução das coordenadas visuais `(x, y)` do alvo (seja por ID de marcador ou candidato editável no topo visual).
   - Movimentação do cursor e clique real via CDP (`Input.dispatchMouseEvent` com `mousePressed` e `mouseReleased`), permitindo que o Chromium execute o hit-testing nativo, foco e ativação de eventos de qualquer framework web.
2. **Teclado Virtual Nativo**:
   - `replaceText` e `typeText` usam `Input.insertText` e teclado virtual nativo, operando sobre o foco estabelecido pelo clique.
   - Remoção completa de `insertIntoRichEditor` (mutações artificiais de `textContent`) e heurísticas com palavras-chave de sites específicos.
3. **Verificação Universal Multi-Sinal**:
   - `DOM_SNAPSHOT_EXPRESSION` expandido para capturar `activeValue`, `activeText` e `editorText` sem truncamento artificial em 500 caracteres.
   - `verifyCommand` valida amostras normalizadas do texto e mutações de estado no DOM.
4. **Camada Visual Expandida**:
   - `VisualPerception` inclui `role="textbox"`, `role="searchbox"` e `role="combobox"`.

### Verificação

- `npm run typecheck` — 0 erros
- `npm test -- --run src/tests/action_agent.test.ts src/tests/human_interaction.test.ts src/tests/assistant_response.test.ts src/tests/visual_perception.test.ts src/tests/page_understanding_service.test.ts` — 57 testes passando
- `npm run build` — Build completo com sucesso

