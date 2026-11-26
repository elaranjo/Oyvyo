# Sessão prolongada local de modelos

Incremento parcial de 4.7/10.8, sem promoção de tarefa ou critério de origem. A baseline aceita continua 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`.

## Protocolo fixado antes da execução

`configuration.json` fixa 20 minutos e 12 ciclos a cada 100 segundos no mesmo host Node e mesmo sidecar. Cada ciclo abre o adaptador, carrega Qwen0.5B e executa JSON restrito `ready:true`; carrega ShowUI para o PNG público e exige grounding não vazio. Uma segunda chamada visual conclui nos ciclos ímpares; nos pares, o produtor precisa observar processamento real antes de cancelar e recusar a saída. Não há avaliador de pixels ou julgamento de qualidade.

Depois, todos os leases são liberados e o adaptador é descarregado. Ambos os PIDs de workers precisam estar ausentes por consulta do sistema. As filas, controllers, leases e mapa de requests pendentes precisam estar vazios; Laya precisa responder ao golden restrito antes/depois. São coletadas três amostras a cada cinco segundos após a liberação. O host/sidecar continuam vivos durante os intervalos entre ciclos. Ao fim dos 20 minutos, o sidecar precisa encerrar normalmente antes de remover os clones do perfil.

Um sampler de um segundo registra RSS e contadores dos processos próprios, heap usado/external/ArrayBuffer do host. Não força GC. Os próprios registros mantidos pelo produtor consomem memória e esse custo permanece incluído. O custo do `ps`, memória compartilhada/comprimida/swap e interferência de aplicativos/cache do OS limitam a interpretação. O relatório final deve registrar gaps observados do sampler; não se presume que o sistema nunca foi suspenso. Uma proteção `caffeinate -i -w <hostPID>` foi vinculada ao host após o início para inibir suspensão por inatividade durante o restante da execução, sem garantir contra suspensão manual.

## Detector declarado

`resource_retention.cjs` compara medianas das nove amostras dos ciclos 2–4 com as nove dos ciclos 10–12. Detecta crescimento acima de `max(128 MiB,20% da mediana inicial)` no RSS e `max(32 MiB,20%)` no heap/external do host. Os pisos são tolerâncias exploratórias explícitas para o instrumento e o workload, não limites globais de produto ou garantia de ausência de leaks menores. O detector recusa ciclos/provas obrigatórias ausentes e não permite alterar a política para acomodar a observação. Os dez testes são fixtures declaradas; incluem crescimento sustentado em cada métrica, outlier isolado e dados/provas inválidos.

Os limites foram fixados antes de iniciar, sem otimização do produto. Mesmo se a etapa passar, esse resultado descreve somente os 20 minutos e o workload do host SDK no Mac, com períodos ativos/ociosos e entrada pública idêntica. Não completa UI do aplicativo, carga variada, captura/browser, memória nativa/GPU ou outros alvos. O gate local de comparação curta predecessor usa outro protocolo (200 ms), e não é aplicado como se este soak de um segundo fosse aquela baseline.

## Evidência e conferência

Produtor: `src/scripts/soak_model_resources.cjs`. Execução e estado: `docs/evidence/complete-agent-architecture/macos-model-resource-soak/`. O manifesto, configuração, módulo de detecção e os 88 sujeitos compilados ficam imutáveis durante a execução. Modelo, runtime ou fonte congelada alterados reprovam a rodada. O analyzer confere recibo, ciclos, duração, PIDs, filas, dados finitos, política e hashes originais antes de registrar o resultado. A suíte e o selo final complementam essa conferência.

## Resultado observado

O mesmo host e sidecar completaram 1.200.001 ms de soak: 12 ciclos, 12 chamadas Qwen de JSON restrito, 18 chamadas ShowUI concluídas e seis canceladas após processamento real. Todos os ciclos confirmaram liberação dos dois workers, filas/controllers/leases/requests vazios e Laya utilizável. Houve saída normal, perfil removido após saída dos descendentes nativos e proteção contra idle sleep encerrada com código zero.

| Medida após liberação | Mediana ciclos 2–4 (MiB) | Mediana ciclos 10–12 (MiB) | Variação (MiB) | Tolerância (MiB) |
| --- | --- | --- | --- | --- |
| rssMiB | 1505.297 | 1497.047 | -8.250 | 301.059 |
| heapUsedMiB | 7.204 | 8.353 | 1.149 | 32.000 |
| externalMiB | 2.349 | 2.412 | 0.063 | 32.000 |

Resultado: `no-growth-above-declared-tolerance`, sem GC forçado. Foram registradas 1271 amostras, máximo intervalo observado de 1253.65 ms e nenhum gap acima de cinco segundos. A comparação utiliza 36 amostras pós-liberação no total; suas janelas inicial/final têm nove amostras cada. Isso não prova ausência de crescimento menor que as tolerâncias ou de vazamento em outro workload.

Os 88 sujeitos compilados e os pesos/manifests/runtimes originais permaneceram inalterados. O conjunto completo de 4.7/10.8 continua aberto para os demais caminhos, UI, carga variada, providers e plataformas.
