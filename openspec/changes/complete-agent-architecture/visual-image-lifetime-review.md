# Referências de imagem no host visual

Incremento parcial de 4.7, sem promoção de tarefa ou critério original. Mantidos 33/55, 22 abertas, 20 implementados/30 parciais/13 sem prova e aceite `not-attested`. O contrato de expectativa permanece aguardando decisão.

## Pergunta e método

A queda de RSS ou o encerramento do worker não demonstram que o host JavaScript deixou de reter uma imagem. O produtor `src/scripts/verify_visual_image_lifetime.cjs` executa hosts Node isolados com o `EmbeddedModels` e SDK compilados atuais. Usa somente o PNG público `showui-red-action-button.png`, carregado do arquivo: o Base64 não é literal do produtor. O supervisor conhece a imagem, mas roda em outro processo e não entra no heap observado.

Cada host passa por dois caminhos separados:

1. **Preparação controlada:** um sidecar fixture retém a resposta de metadados. Os controles positivos capturam o heap com o caller ainda dono da imagem e depois com a chamada visual esperando metadados. O cancelamento deve resolver sem a resposta de metadados; então o heap é capturado antes da resposta atrasada e depois de aposentá-la. Nenhum load ou RPC visual tardio é permitido; contadores e controllers devem ser liberados.
2. **ShowUI real:** `EmbeddedModels` usa SDK, sidecar Rust e worker llama.cpp reais. Uma inferência grounding precisa produzir texto não vazio (sem julgar sua correção). Na seguinte, o produtor observa `processing task` no stderr do worker antes de cancelar e exige `AbortError`, sem saída aceita. Há snapshots depois do sucesso, do cancelamento reconciliado e do unload. O PID do worker precisa desaparecer antes de encerrar o sidecar, que deve sair normalmente com código zero.

Os perfis recebem clones APFS dos artefatos instalados; runtime por caminho explícito, sem depender do PATH do usuário. O ambiente do filho contém somente campos declarados. Não há download, modelo alternativo, provider remoto, dados pessoais ou browser aberto por este ensaio.

## Detecção e controles negativos preservados

O V8 trunca as entradas de strings de seus heap snapshots em 1.024 caracteres. A tentativa inicial procurava o Base64 completo (3.432 caracteres) e não detectou sequer os controles positivos; também omitiu o caminho do runtime. Essa tentativa é inválida como prova de liberação e está preservada em `before-detector-runtime-fix`, com falha antes da inferência e encerramento normal.

O detector corrigido procura o prefixo exato de 1.024 caracteres do Base64 público em entradas de strings do heap. Dois controles positivos por processo precisam detectá-lo. Cinco snapshots posteriores precisam deixar de detectá-lo. `global.gc()` e uma passagem de event loop antecedem cada captura. A evidência é de ausência de uma representação alcançável com esse prefixo após GC; não prova ausência de fragmentos menores, strings transformadas ou bytes fora do heap V8.

Uma rodada intermediária passou, mas o harness liberava o último lease depois do unload e criava um timer de cooldown de 60 s desnecessário antes de sair. Foi preservada em `before-final-unpin-cleanup`; a versão final chama unload também após o unpin. Isso corrige a limpeza do produtor, sem alterar o produto nem seu cooldown.

## Resultado e alcance

Três rodadas independentes da versão final exigem: seis controles positivos detectados, quinze snapshots aposentados sem o prefixo, três inferências ShowUI reais concluídas, três cancelamentos após processamento observado e três liberações de worker antes da saída normal do sidecar. Resultados brutos, hashes dos snapshots, produtores e recibos de limpeza estão em `docs/evidence/complete-agent-architecture/visual-image-lifetime/`. Os heaps brutos são temporários e removidos após derivar contagens/hashes; não são exportados como diagnóstico do browser.

Os 88 sujeitos compilados e o binário Rust permanecem iguais ao selo predecessor. Pesos, manifests e runtimes originais são conferidos por hash após as rodadas; fontes do produtor, helper, SDK, EmbeddedModels, binário, runtime e PNG são vinculadas nos recibos. O ambiente e o GC instrumentado impedem usar os tempos deste ensaio como baseline de desempenho.

Essa prova é limitada ao PNG e aos estados examinados nos adaptadores de host. Não cobre memória nativa/HTTP, GPU, zeroização, múltiplas representações/fragments, frame original do browser, todos os caminhos de captura, sessão prolongada, combinação completa de providers ou outros sistemas operacionais. Não confirma pixels, qualidade de grounding ou efeito de ação. ShowUI permanece auxiliar e nenhuma avaliação multimodal capaz/autorizada é simulada como real. **4.7 permanece aberta.**
