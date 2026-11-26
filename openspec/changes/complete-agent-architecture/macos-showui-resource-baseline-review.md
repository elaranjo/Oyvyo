# Baseline ShowUI no host SDK do Mac

Evidência parcial de 4.7, 10.7 e 10.8. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova, 124 cenários/63 origens e aceite `not-attested`. Não altera modelo, contrato de expectativa nem budgets de release.

## Execução

`src/scripts/benchmark_showui_resources.cjs` usa os adaptadores `EmbeddedModels`, SDK, sidecar Rust, worker ShowUI e Laya reais. Cada processo prepara clones APFS dos modelos instalados num perfil temporário, usa runtimes explícitos e confere seus hashes. Não executa downloads. Antes e depois das inferências, uma decisão ONNX com golden restrito `ready/none` confirma que Laya está utilizável; esse golden não avalia qualidade geral.

Três processos independentes executam três chamadas por processo, sempre com o mesmo PNG público e a mesma pergunta de grounding. A primeira exige ausência de worker visual; as duas seguintes exigem o mesmo PID. Abrir o painel no adaptador não pode carregar ShowUI. Fechá-lo depois das chamadas precisa retirar o worker antes de encerrar o sidecar. O adaptador faz o unload visual ao fechar, sem esperar o cooldown de raciocínio; este ensaio não carregou Qwen.

O escopo é **host Node/SDK + sidecar + worker**, não main/preload/renderer do aplicativo. Não existe entrada IPC direta para disparar essa inferência isolada pelo app. A prova empacotada de Qwen/UI anterior mantém seu escopo, sem ser promovida a ShowUI. Os probes deste ensaio medem o RPC de status Laya durante a chamada visual, não latência de UI ou input físico.

## Instrumentação e qualificação

`ps` amostra a árvore do processo próprio a cada 200 ms e nos limites das fases. O processo `ps` do instrumento é excluído. RSS é soma de páginas residentes e pode contar páginas compartilhadas mais de uma vez; não mede memória exclusiva, compressão, swap nem pico instantâneo. A própria amostragem tem custo. OS/cache de arquivos e demais aplicativos não são controlados.

A latência termina no settlement da promessa real de `analyzeImage`, antes do próximo ciclo do monitor. Inclui consulta/verificação de artefatos, carga se necessária, inferência e transporte; não é tempo até primeiro token, token/s nem somente tempo de carga. As consultas de status que cruzam o término estão identificadas separadamente. A repetição de PNG/pergunta pode se beneficiar do cache de contexto do worker; não representa distribuição de tarefas variadas.

CPU compara contadores OS por PID entre os endpoints e informa a cobertura. Na primeira carga há um worker novo sem contador inicial: **a CPU fria é parcial**. Nas chamadas com worker reutilizado, o pareamento permite a soma dos processos observados, sujeita à precisão dos contadores e ao intervalo curto. Processos que nascem e morrem entre amostras podem não aparecer. Quantis nearest rank e desvio padrão populacional são descritivos; n=3 frio e n=6 quente não estabelecem budgets estáveis por plataforma.

A tentativa inicial concluiu três inferências, liberou o worker e encerrou o sidecar, mas tentou novo unload após a saída e recebeu `Embedded model release is unconfirmed`. Ela também media a latência depois de observar o término pelo monitor. Foi reprovada como rodada aceita e preservada com seu produtor em `before-terminal-cleanup-and-clock`. O produtor corrigido evita unload depois da saída e marca o settlement diretamente. Não houve alteração de produto.

## Evidências e limites restantes

Resultados de cada rodada, amostras por PID/tipo, probes, ambiente, hashes, resumo e recibos de saída estão em `docs/evidence/complete-agent-architecture/macos-showui-resource-baseline/`. A versão final exige três rodadas positivas, saída normal do sidecar e ausência dos descendentes nativos observados antes de remover cada perfil. O host Node remove o perfil depois da saída desses descendentes e em seguida termina normalmente, como confirma o runner. Modelos/manifests/runtimes originais e os 88 sujeitos compilados são conferidos novamente depois das execuções.

Texto de grounding não vazio prova inferência, não correção de localização, confirmação de pixels ou entrega de tarefa. Faltam execução visual integrada no app, avaliador multimodal capaz/autorizado, carga variada, sessão prolongada, outros alvos e os budgets/gates completos. RSS depois da liberação não prova ausência de referências ou vazamento; o ensaio V8 predecessor cobre apenas os seus estados e prefixo de imagem. Nenhuma tarefa completa é inferida destes números.

## Números observados neste Mac

Apple M2 Pro,10cores lógicos,16GiB;Node24.22.1/macOS arm64. Três chamadas com worker ausente e seis com o mesmo worker. Valores p50 / p95.

| Medida | Worker ausente (n=3) | Mesmo worker (n=6) |
| --- | --- | --- |
| Chamada completa (ms) | 12808.64 / 15053.57 | 130.17 / 149.51 |
| Pico RSS observado da árvore (MiB) | 2962.47 / 3012.38 | 2771.00 / 2838.53 |
| Pico RSS observado do worker (MiB) | 2695.80 / 2787.77 | 2692.08 / 2782.38 |
| CPU por endpoints (% de um core; fria parcial) | 58.82 / 58.97 | 52.45 / 60.63 |
| RPC status inteiramente pendente (ms) | 0.16 / 0.26 | 0.17 / 23.41 |

Retirada do worker depois de fechar o painel: p50 30.53 ms / p95 34.76 ms. RSS agregada antes: p50 1712.98 MiB; depois da liberação: p50 1530.97 MiB, com nove amostras pós-liberação. Essa diferença não é memória exclusiva nem prova de ausência de leak.

`cold-worker`: 394 probes contidos, 0 cruzando o término; status máximo contido 28.07 ms. CPU: 3 processos sem par inicial e 0 regressões de contador.

`warm-worker`: 12 probes contidos, 0 cruzando o término; status máximo contido 23.41 ms. CPU: 0 processos sem par inicial e 0 regressões de contador.

## Limite observado na classificação do processo

Em cada rodada há uma amostra pós-chamadas, durante a liberação, com o mesmo PID conhecido do worker classificado como `other` e contadores RSS/CPU zerados. A causa não foi demonstrada; não se afirma estado zumbi. As linhas brutas permanecem nos datasets e estão indexadas em `classification-review.json`. Logo depois o produtor confirmou o PID ausente por `kill(pid,0)` antes de encerrar o sidecar. Esses eventos não são endpoints das fases de CPU nem amostras pós-liberação aceitas. A liberação se apoia na ausência confirmada do PID, não no rótulo ou nos contadores zerados.
