# Page Understanding

O `PageUnderstandingService` coleta o documento renderizado antes do planejamento do agente. Ele separa texto completo, blocos de conteúdo, regiões, controles, estados e sinais de evidência. A classificação é probabilística: páginas baseadas em `div` usam atributos, ARIA, geometria, estilo e comportamento como evidências, sem transformar um `id`, `class` ou `name` em identidade permanente.

Cada coleta cria um `observationId` e uma geração nova. Referências de uma coleta anterior são inválidas depois de nova observação, navegação ou alteração relevante. O texto é obtido diretamente do DOM e não exige scroll; conteúdo virtualizado ou limitado é marcado como parcial para que o agente decida explorar a página.

## Diagnóstico e rollback

Para desativar temporariamente o snapshot rico, inicie o processo com `OYVYO_PAGE_UNDERSTANDING=false`. O agente retorna ao contexto visual legado, sem apagar as referências nem alterar o documento da página. Para reativar, remova a variável ou defina `OYVYO_PAGE_UNDERSTANDING=true`.

Os logs registram apenas contagens, tamanho, geração e parcialidade; o snapshot bruto não é persistido. A árvore de acessibilidade é usada quando o CDP a oferece e ignorada quando indisponível.

## Limitações conhecidas

- Conteúdo ainda não renderizado, virtualizado ou protegido por iframe cross-origin não pode ser inventado; aparece como parcial ou inacessível.
- Screenshot continua útil para relações visuais, canvas e controles sem DOM, mas não é a fonte primária de texto.
- Ações precisam usar referências atuais do Set-of-Marks; seletores frágeis e o “primeiro elemento parecido” não são fallback válido.
