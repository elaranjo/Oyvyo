# Proposta para corrigir a conclusão com modelos externos

## Problema observado

Com `deepseek-v4.1-flash:cloud` e orientação adicional de schema aplicada somente por proxy experimental, a avaliação classificou como concluída uma tarefa cuja página sintética informava que nenhum comprovante havia sido emitido. O sidecar entrou em `Completed`. O harness não possuía receptor de entrega; portanto a resposta `success: false` não comprova que o chat integrado estaria protegido. O experimento original, seus hashes e suas limitações estão na revisão adjacente.

## Alteração proposta

1. Manter o schema obrigatório e tratar respostas inválidas como inconclusivas, sem ampliar permissões nem corrigir silenciosamente a saída do modelo.
2. Antes da transição nativa para `Completed`, exigir uma revisão separada da relação entre objetivo original, evidência atual e resposta proposta, com resultado fechado `supported`, `contradicted` ou `uncertain` e vínculo à mesma revisão, observação e escopo. A revisão não deve herdar a conclusão nem apenas conferir se a citação existe. Em contradição, dúvida, indisponibilidade ou mudança de contexto, a conclusão deve permanecer não confirmada e passar à recuperação aplicável.
3. Tratar essa revisão como uma defesa probabilística adicional, não como prova matemática: o mesmo modelo pode repetir o erro. Fixar previamente casos positivos, negativos e adversariais, e exigir avaliações reais repetidas e holdout; reprovar qualquer falso sucesso. Se os resultados não qualificarem a abordagem, não habilitá-la como conclusão confiável.
4. Exercitar também o caminho real de chat com receptor de entrega, preservando o estado interno e a resposta apresentada. Manter imagens sintéticas sob consentimento e os demais provedores fora das alegações de qualidade desta rodada.

## Limites e decisão

A especificação atual exige avaliação independente e ausência de falso sucesso, mas não define esta segunda revisão semântica de conclusão nem como lidar com a correlação de erros ao usar um único modelo. A proposta altera o caminho de conclusão e pode aumentar latência e suspensões incorretas. Ela requer revisão dos artefatos da change e validação antes de ativação. Não substitui o contrato tipado de efeitos nem garante correção universal.
