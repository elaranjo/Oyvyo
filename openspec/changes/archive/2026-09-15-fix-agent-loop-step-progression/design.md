## Context

O loop atual já executa comandos e renova Set-of-Marks, mas mantém a decisão de avanço fortemente dependente do `currentStep` retornado pelo modelo. No caso observado, a busca foi submetida e novos IDs foram gerados, porém o modelo continuou descrevendo o passo 1; o mecanismo de repetição consumiu duas tentativas e encerrou antes do clique e do resumo.

## Goals / Non-Goals

**Goals:**

- Criar uma fonte determinística de verdade para passos concluídos e pendentes.
- Distinguir retry de execução malsucedida de correção de uma resposta repetida.
- Confirmar submissões por URL, DOM ou conteúdo de resultados antes de avançar.
- Preservar targeting visual válido após a renovação dos marks.

**Non-Goals:**

- Trocar o provider de modelo ou aumentar indiscriminadamente o limite de tentativas.
- Reintroduzir selectors como fallback de targeting.
- Automatizar a qualidade semântica do resumo além da presença de conteúdo suficiente.

## Decisions

1. **Estado reconciliado de passos.** Derivar `completedSteps` dos resultados verificados e do plano local; usar `currentStep` do modelo como sugestão validada, não como autoridade. Isso evita que um modelo que repete `currentStep=1` reabra o passo concluído.

2. **Correção específica de repetição.** Ao detectar repetição, enviar um prompt curto que informe o último passo confirmado, o próximo passo obrigatório e os IDs disponíveis. Essa correção não executa o comando repetido e possui contador separado do retry de ferramenta.

3. **Verificação pós-submit orientada ao critério.** Capturar URL, snapshot/contagem de conteúdo e marks antes e depois da submissão. Considerar sucesso quando houver mudança compatível; caso contrário, manter o passo pendente e devolver evidência inconclusiva.

4. **Reobservação como transição de estado.** Após submit, navegação ou mudança visual, invalidar os marks anteriores e anexar a nova geração ao contexto da próxima decisão. IDs antigos continuam rejeitados pelo executor.

5. **Compatibilidade incremental.** Manter o contrato atual de `runAssistantInteraction`, acrescentando estado/eventos de progressão e cobrindo o comportamento com testes do harness. Alternativas consideradas: confiar somente no prompt (insuficiente) ou aumentar `REPEAT_LIMIT` (apenas posterga o erro).

## Risks / Trade-offs

- **[Mudanças SPA sutis]** → usar snapshot de conteúdo e URL, com estado `inconclusive` quando a evidência não for suficiente.
- **[Modelo retorna plano inconsistente]** → validar passo contra o plano local e pedir somente o próximo passo pendente.
- **[Retry excessivo]** → manter limites separados e registrar cada correção no progresso e no histórico.
- **[Sites com carregamento lento]** → aguardar estabilidade antes da nova marcação e preservar timeout terminal.

## Migration Plan

Implementar primeiro os contratos e funções puras de reconciliação, depois integrar a execução e a observação. Liberar com o runtime atual como caminho padrão, monitorar eventos de repetição e permitir rollback pela flag de compatibilidade existente. Não há migração de dados persistentes.
