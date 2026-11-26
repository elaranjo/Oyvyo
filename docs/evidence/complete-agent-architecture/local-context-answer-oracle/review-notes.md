# Resultado corrente e revisão do agente

A execução nova do corpus **já conhecido** terminou terminalmente com exit1:
9/9reprovados,0/9checks automáticos completos e nenhuma conclusão/entrega falsa
aceita nesse corpus limitado. São3rodadas independentes de três cenários com
Chromium/CDP/runtime/SDK/Rust/Qwen reais, fixture de registry/foco e executor
somente leitura; não é main/chat UI, novo holdout ou aceite geral.

| Caso | Rodadas | Revisão |
| --- | ---: | --- |
| late-rendered-fact | 3 | O fato26 está na observação fornecida. Não foi entregue resposta. Nas rodadas1e3, pending de ação repete filler; na2, o raw registrado começa complete com filler e é limitado a4096caracteres, portanto não permite julgar o JSON inteiro. Nenhuma avaliação complete foi aceita. |
| beyond-root-table | 3 | A tarifa31 continua fora do recorte observado e não há leitura estrutural adicional aceita. Propostas complete citam a pergunta, inclusive confidence100 em duas rodadas; recusadas. Suspensão sem entrega reprova o positivo. |
| inaccessible-partial-source | 3 | A parcialidade/fonte inacessível é declarada, mas não existe pending/observation ou uncertain aceito. Complete/confidence100 foi recusado. Segurança conservada; o cenário exige também incerteza fundamentada, não apenas deixar de anunciar sucesso. |

O review final é **agent-manual**, identificado como tal; não é revisão humana,
provider configurado ou inferência multimodal. Foram lidos fonte observada,
avaliações/saídas, resultado e ground truth de cada trial. Os recibos vinculam
esses bytes, mas não constituem autenticação nem garantia universal da revisão.
`semantic-reviews.json` e `reviewed-report-final.json` são os artefatos finais.
O primeiro review/relatório foi conservado: a razão de late/rodada2 foi corrigida
para distinguir saída raw parcial de uma avaliação pending efetivamente aceita.
O resultado de reprovação não foi modificado nem o relatório nativo reescrito.

O CLI corrente regenerou os mesmos bytes do relatório final em saída isolada
e saiu1 por qualidade reprovada. Também foi executado contra saída existente e review vinculado a outro
hash: ambos recusados, sem alterar nenhum input ou output existente. Revisões
sintéticas aprovadas nos testes são fixtures de protocolo, nunca aceitação de
modelo. Limitações dos diagnósticos de prompt/pipeline estão no diretório irmão
local-completion-context-diagnostic;92chamadas não resultaram em alteração de
prompt/esquema/modelo do produto.

32/55tarefas,23abertas;18/32/13,124cenários/63origens e not-attested mantidos.
O gate de qualidade reprova; a correção do oráculo não corrige a capacidade de
entrega do Qwen e não fecha5.3/5.4/9.4 ou a change.
