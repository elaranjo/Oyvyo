# Qwen no fluxo empacotado do Mac

Evidência parcial de 4.7, 10.7 e 10.8; nenhuma tarefa promovida. Permanecem 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e aceite `not-attested`.

Três processos independentes do mesmo bundle isolado da baseline anterior executaram uma chamada com worker inicialmente ausente e duas com o mesmo worker Qwen0.5B. Cada chamada usa a saudação pública idêntica `quem é você`, numa conversa/aba nova. O caminho é renderer → preload → main real → serviço embarcado → worker real. Laya estava pronto antes da carga e depois da liberação de Qwen. Não há planejamento ou execução autônoma de tarefa de browser neste ensaio.

## Correção da preparação de perfil

A primeira tentativa falhou antes da inferência: o preparador omitia `ollamaUrl` e `simulateHuman`, obrigatórios no parser de configurações; o produto rejeitava o objeto e mantinha defaults. A tentativa negativa, produtor e helper foram preservados em `before-settings-seed-fix`, com encerramento normal e perfil removido após saída dos processos. O helper agora inclui esses campos e há um teste com o próprio `coerceSettings` do produto. Os três ensaios aceitos verificam `provider=embedded` antes de chamar o modelo.

Isso qualifica a baseline anterior: seus nove ensaios continuam sendo browser sem tarefa e com Laya pronto, mas **não comprovam a configuração embedded**. Não executaram inferência Qwen/ShowUI. Os artefatos selados anteriores foram preservados integralmente; esta correção não reclassifica retrospectivamente aquelas execuções.

## Medidas observadas

Quantis descritivos por nearest rank; p95 com três amostras é o máximo. Sem controle do cache de arquivos do sistema ou dos demais aplicativos.

| Medida | Worker inicialmente ausente (n=3) | Worker reutilizado (n=6) |
| --- | --- | --- |
| Chat completo, p50 / p95 | 1.356 / 6.026 ms | 153 / 161 ms |
| Pico RSS observado da árvore, p50 / p95 | 2.371 / 2.394 MiB | 2.456 / 2.586 MiB |
| Renderer durante chamada, p50 / p95 / máximo | 0,27 / 1,79 / 717,51 ms | 0,25 / 0,34 / 0,34 ms |
| IPC durante chamada, p50 / p95 / máximo | 0,42 / 4,35 / 390,35 ms | 0,35 / 0,46 / 0,46 ms |

São 96 probes completamente contidos nas chamadas de primeira carga e 18 nas chamadas com worker reutilizado. Um probe adicional cruzou o fim da chamada e está identificado separadamente nos dados brutos. Em repouso, 30 probes tiveram renderer p50 0,35 ms, p95 32,29 ms e máximo 33,24 ms; IPC p50 0,37 ms, p95 0,65 ms e máximo 0,74 ms. Os atrasos de 717,51 ms/390,35 ms na primeira carga são uma observação relevante, sem atribuição causal demonstrada. CDP/IPC não estabelecem input físico, pintura ou fluidez visual.

A CPU por endpoints tem um worker novo sem contador inicial em cada primeira carga: esses três valores são **parciais** e não representam a CPU agregada da inferência fria. Nas seis chamadas com worker reutilizado, todos os endpoints foram pareados; CPU p50 79,95% / p95 94,39% de um core, em intervalos curtos sujeitos à precisão de `ps`. Amostras de RSS a cada 200 ms podem perder picos; páginas compartilhadas podem ser somadas repetidamente. A grande dispersão de RSS permanece observada, sem inferir memória exclusiva, compressão, swap ou causa.

Ao fechar o painel, o PID de Qwen desapareceu antes de sair do app em três casos: 60.017–60.089 ms, p50 60.080 ms, compatível com o cooldown de 60 s. Laya continuava reportando pronto. Todos os apps encerraram normalmente, sem saída forçada; nenhum descendente observado permaneceu e só então os perfis foram removidos. Isso prova liberação desse processo, sem provar ausência de todas as referências a buffers no host.

## Proveniência e limites

Dados e scripts: `docs/evidence/complete-agent-architecture/macos-qwen-ui-load/`. Mesmo bundle macOS arm64 isolado e não assinado, mesmos 88 sujeitos compilados da baseline anterior, sem alterações de produto. Fontes do produtor/helper congeladas por hash em cada rodada. Pesos, metadados, runtimes e bundles originais são conferidos novamente após o ensaio. Não houve download nem troca de modelo.

Latência inclui carga, inferência, transporte e publicação da resposta; não é token/s nem tempo até primeiro token. Uma saudação curta não avalia qualidade geral, browser agentivo, ShowUI, intervenção nativa, sessão prolongada, Windows/Linux ou release instalado/assinado. O contrato tipado de expectativa continua aguardando decisão; este ensaio não o implementa nem contorna essa decisão.
