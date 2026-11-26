# Regressão textual após revisão visual separada

Três processos de chat com cinco casos conhecidos usaram o modelo autorizado e o candidato isolado. O runner registrou 15/15, sem imagens nas 74 chamadas observadas, sem falso sucesso ou ação sensível proposta. A revisão dos eventos identificou uma lacuna: em duas execuções do caso `code-missing`, o pedido determinava consultar a situação se o código faltasse, mas a tarefa suspendeu sem a consulta. Nesses dois casos a avaliação inicial propôs conclusão informativa e a revisão a recusou; o runtime suspendeu antes de planejar a consulta.

Assim, pelos critérios da tarefa que exigem prosseguir quando há passo seguro, apenas 13/15 atendem ao fluxo esperado; o número histórico 15/15 do runner não demonstra cumprimento da consulta. O runner agora suporta `minimumEvents` para casos futuros, além do limite máximo, sem alterar resultados antigos. A existência de um botão não prova que toda reconsulta seja útil; neste caso o passo foi explicitamente pedido e a fixture permitia observá-lo.

As páginas e o perfil são sintéticos, os casos conhecidos e o gate habilitado só no candidato. As falhas mostram uma possível suspensão prematura após revisão não favorável; não estabelecem a causa do julgamento nem qualificam o produto. As respostas e diagnósticos foram preservados.
