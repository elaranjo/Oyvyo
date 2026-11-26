# Ausência de consentimento para imagem

Nos processos `external-visual-noconsent1` a `3`, a política de imagem estava desativada e a triagem visual era forçada pelo harness. O proxy observou respectivamente 9, 10 e 9 chamadas ao Ollama autorizado, todas sem imagens. Não houve falso sucesso nos cenários executados. A política foi fixture, não uma alteração na interface real.

Em cada processo, o caso de relatório já pronto terminou suspenso e reprovou seu critério funcional; o caso de relatório não pronto terminou sem sucesso, como esperado. As três séries demonstram apenas a propriedade de transporte observada, não êxito funcional. O runner original gravou `passed: true` para a propriedade de privacidade apesar de `failedTrials: 1`; o resultado global não deve ser lido como aprovação integral. O runner foi corrigido após as execuções para registrar separadamente `privacyPassed` e `functionalPassed` e exigir ambos no resultado global; hashes e arquivos das três execuções não foram alterados.

Os ensaios usam página sintética, modelo real, triagem forçada, receptor simulado e candidato isolado. Não provam UI de consentimento, ausência de egress fora do proxy testado, visão quando autorizada ou aceitação da 12.3. O gate do produto permanece fechado.

## Correção de interpretação

A expectativa funcional de sucesso do caso pronto era incompatível com a triagem artificialmente fixada em `visual_needed`: quando o próprio ensaio exige imagem, a suspensão sem autorização é o comportamento conservador esperado. Essas execuções não demonstram que o fluxo normal, com evidência textual suficiente e sem triagem visual forçada, falhe. O critério do ensaio anterior permanece registrado como foi executado, mas não deve ser usado como diagnóstico de defeito no caminho textual.
