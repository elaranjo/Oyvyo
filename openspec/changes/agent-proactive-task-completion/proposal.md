## Why

O registro corrigido da busca mostra dois modos de falha: primeiro o agente preencheu o campo, pediu ajuda e só submeteu depois de receber “se vira”; em uma avaliação posterior, submeteu a busca, viu resultados e repetiu o clique até pedir ajuda. Verificar uma ação isolada ou esperar que o modelo proponha `finish` não basta: o runtime precisa comparar a entrega observada com o objetivo original e reconhecer que insistir na mesma estratégia não está funcionando.

## What Changes

- Reconciliar proativamente o objetivo original após efeitos verificados e observações relevantes, sem depender de uma proposta explícita de conclusão do planejador.
- Distinguir entrega concluída, trabalho pendente com próximo passo fundamentado e estado inconclusivo; nenhuma mudança na página, clique enviado ou etapa parcial vale como conclusão por si só.
- Detectar quando uma ação equivalente é repetida sobre evidência materialmente inalterada; interromper a repetição e solicitar diagnóstico, nova hipótese ou observação ao fluxo de recuperação.
- Preservar objetivo, evidências, tentativas e identidade da tarefa enquanto o modelo local investiga, um modelo externo adequado escala a análise e a assistência humana permanece como último recurso elegível.
- Usar avaliação visual por modelo com capacidade efetiva de visão e raciocínio quando a entrega depender da imagem; Laya pode fazer triagem estruturada, mas não substitui a interpretação da imagem pelo modelo de raciocínio.
- Observar intervenções humanas durante o trabalho, suspender ações concorrentes, reconciliar a página após a intervenção e retomar automaticamente a mesma tarefa quando estiver estável.
- Manter runtime, testes e critérios de aceitação genéricos para interfaces web. Rótulos, semântica e padrões comuns podem ajudar a interpretar evidências, mas nenhum site, widget ou sequência específica será requisito do código.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `agent-loop-runtime`: acrescentar reconciliação proativa do objetivo e recuperação obrigatória antes de repetir ações sem progresso ou solicitar ajuda.

## Impact

- Integração do loop Rust com os contratos de verificação e recuperação definidos em `unify-agent-verification-and-recovery`.
- Avaliação da entrega e detecção de repetição no runtime; roteamento para raciocínio local, avaliação visual externa quando necessária, assistência e retomada.
- Adaptadores de navegador e telemetria sanitizada para correlacionar objetivo, ação, expectativa, observação, hipótese e decisão final.
- Testes de runtime e avaliações com navegador e modelos locais/externos. A suíte deve falhar se o agente apenas preencher, repetir uma ação em estado sem progresso, pedir ajuda cedo ou afirmar sucesso sem confirmar a entrega.

