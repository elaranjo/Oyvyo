# Diagnóstico de geração de resposta — Qwen0.5B, Mac

Quatro processos independentes executaram 17 chamadas de desenvolvimento com
SDK/Rust, loader de integridade e pesos reais. São entradas públicas, conhecidas
após o primeiro uso; uma rodada por combinação. Não são holdout, chat completo,
prova de execução browser, gate semântico ou amostra de desempenho aceita.

| Controle | Chamadas | Resultado observado |
| --- | ---: | --- |
| Schema atual versus quote de até 512, três textos curtos | 6 | Todos pending/answer=null, embora os fatos estivessem disponíveis. Nenhuma melhora nessas entradas. |
| Mesmo schema com orientação explícita para responder na avaliação | 6 | Todos pending/answer=null; variante de síntese inventou quote a partir da pergunta. Orientação experimental não aplicada. |
| Geração somente de answer, sem decidir conclusão | 3 | Fato e síntese copiaram a pergunta; caso negativo respondeu à situação observada. Variante não aplicada. |
| Contexto longo, baseline versus quote de até 512 | 2 | Baseline esgotou saída em quote e não fechou JSON (8.653 ms). Limitado fechou JSON e respondeu 37 (2.019 ms). Quote escolhida era filler, portanto não prova sustentação da resposta por essa citação. |

Não se convertem as checagens lexicais em avaliação semântica. Em answer-only,
quoteGrounded/confidenceValid aparecem false porque esses campos não existem
nesse schema; não constituem erros contratuais do controle. O julgamento manual
observa os textos integrais em results.json, sem reescrever as métricas brutas.
A ausência de esgotamento nos controles curtos não refuta nem prova a hipótese
para entradas longas. O último controle reproduz diretamente esse mecanismo.

Somente maxLength=512 na geração local da citação foi selecionado para o produto,
com validação própria em ../local-completion-quote-budget/. O limite não reduz
texto observado nem substitui a resposta por citação. Problemas de raciocínio,
identificação de tarefa e fonte continuam em aberto. O Qwen0.5B foi preservado.

Os caminhos de produtor no freeze apontam probe.cjs no instante da execução.
As versões históricas exatas foram preservadas como probe-quote-bound.cjs,
probe-clarification.cjs e probe-answer-only.cjs. O probe.cjs atual corresponde ao
controle longo. O selo do incremento verifica esses mapeamentos, além das fontes
e compilados anteriores do schema preservados no diretório irmão. Nenhum freeze
histórico é atualizado para fingir execução com o código novo.
