# Baseline local do browser no macOS com Laya residente

Incremento parcial de 10.7/10.8. Esta medição cobre o browser sem tarefa de agente ativa, com os modelos instalados em perfis isolados e Laya pronto. Não encerra as medições sob inferência, a sessão prolongada ou os demais alvos. 33/55 tarefas e classificação 20/30/13 mantidas; aceitação `not-attested`.

## Candidato e método

Foi clonado um bundle macOS arm64 isolado, preservando o pacote histórico. Os campos de runtime do manifesto foram confrontados com o projeto, o diretório `dist` foi substituído pelos bytes atuais e o sidecar nativo foi atualizado. A integridade do novo asar foi atualizada, sem desativar sua verificação. Os 88 sujeitos compilados foram extraídos/conferidos por SHA-256, e o verificador de recursos do pacote passou. A árvore inteira do bundle é congelada antes/depois. É um bundle de teste sem assinatura de distribuição, não uma instalação limpa ou homologação de release.

O benchmark usa main, renderer, preload e serviços do pacote. Em cada processo/perfil novo, copia os artefatos instalados por clone de arquivos, sem alterar pesos ou metadados originais, e espera o status de Laya ficar pronto antes das operações de abas. O painel do agente fica fechado e não há tarefa ou inferência Qwen/ShowUI solicitada. As páginas de teste são públicas, sintéticas e servidas por HTTP loopback, sem recursos externos na própria fixture. A atividade de rede de outros serviços/OS não é monitorada por este instrumento.

São três processos por configuração de 5, 15 e 30 abas. Abrir mede a chamada preload até o DOM da fixture ficar pronto; alternar mede o round-trip da API; fechar mede até a contagem de abas mudar. São tempos dessas operações, não latência de input físico, paint, fluidez visual ou resposta a tarefa real. A inicialização mede spawn até o target `index.html` do CDP, não o primeiro frame efetivamente pintado. Há perfis/processos novos e cache de arquivos do sistema não controlado; não é boot frio do OS.

Após estabilização limitada, o instrumento soma RSS da árvore de processos e coleta deltas de CPU. Chromium usa contadores de maior precisão do CDP quando há correspondência de PID; sidecar/workers usam contadores do OS. Cada fonte usa seu próprio intervalo de relógio. Processos novos/encerrados entre endpoints podem escapar à medição; cobertura e regressão de contadores são declaradas nos dados brutos. RSS compartilhada pode ser contada mais de uma vez. CPU é percentual de um core lógico, podendo exceder 100%. O sampler e os demais aplicativos do host introduzem interferência; isso não é um laboratório isolado.

Os relatórios incluem amostras, p50/p95 por posto mais próximo, média, dispersão descritiva, mínimo/máximo e hardware. Com três amostras de startup por configuração, p95 equivale ao maior valor observado; não é uma estimativa robusta da cauda populacional. A resolução da janela não é normalizada por este benchmark. Os recursos e tempos deste host não autorizam budgets dos outros alvos.

## Correções do instrumento

O hash do asar agora corresponde ao executável selecionado, sem fallback para a pasta `release` padrão. Os bytes selecionados são conferidos novamente ao final. O supervisor aguarda exit confirmado após TERM/KILL, confere a ausência dos descendentes observados e só então remove o perfil. Falha de encerramento retém o perfil e reprova a execução. CPU deixa de omitir o sidecar e usa intervalos próprios para não atribuir a mesma duração a snapshots coletados em instantes diferentes.

Os testes dirigidos exercitam pacotes escolhidos nos três layouts de plataforma, término real de processos, recusa de limpeza sem exit, inclusão de CPU nativa, churn/reset e relógios distintos. Suporte de código aos três layouts não comprova execução nativa fora do Mac.

## Resultados descartados e limites restantes

Foram preservadas as tentativas de preparação que exigiram normalização dos campos do manifesto e atualização do cache interno do leitor de asar. Nenhum app foi iniciado nessas tentativas. A falha do clonefile forçado via Node foi corrigida usando o clone nativo do Mac, sem fallback silencioso para cópia de vários GB. O perfil dessa falha foi removido antes de relançar a exceção.

Cinco rodadas diagnósticas anteriores à correção dos relógios de CPU foram preservadas e interrompidas de forma controlada pelo processo do app pertencente ao ensaio. Sua CPU não integra a baseline corrigida. Não houve reaproveitamento de números desses ensaios para fazer passar os resultados finais.

Permanecem: carga real de agente/inferência e UI simultâneas, frio/quente dos modelos, pico/liberação ShowUI e buffers, sessão prolongada, budgets justificados com a baseline completa, Windows/Linux, assinatura e instalação/upgrade/rollback. O recurso externo ausente continua sendo gate, não defeito suprido por simulação. A decisão sobre a expectativa tipada em 5.1 é independente desta medição e segue pendente.

Evidência detalhada em `docs/evidence/complete-agent-architecture/macos-browser-resource-baseline`: relatório final, checkpoints brutos de cada rodada, identidades do bundle/compilados, método, resultados de validação e selo.


## Números observados neste Mac

Três processos por configuração; RSS em MiB (as chaves históricas usam `rssMb`). Valores p50 / p95.

| Abas | Startup (ms) | Abrir (ms) | Alternar (ms) | Fechar (ms) | RSS ociosa (MiB) | CPU (% de um core) |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | 345.9 / 391.2 | 82.0 / 146.8 | 3.4 / 4.3 | 3.2 / 5.0 | 1940.5 / 1999.6 | 15.9 / 19.6 |
| 15 | 357.6 / 381.6 | 82.8 / 118.7 | 3.1 / 4.4 | 2.5 / 4.7 | 2866.3 / 2890.7 | 17.0 / 20.2 |
| 30 | 376.0 / 379.6 | 82.1 / 107.0 | 3.6 / 5.6 | 2.7 / 4.9 | 4032.2 / 4186.7 | 17.8 / 20.9 |

Os dados brutos e o resumo JSON incluem dispersão, intervalos de CPU por fonte, RSS do sidecar, tempo até Laya pronto e recursos após fechar as abas. Esses números não são budgets de release nem prova de carga real de agente.

No cenário de 30 abas houve variação material de RSS: o sidecar teve uma amostra de aproximadamente 313 MiB, contra mediana de 1.076 MiB; uma amostra após fechar abas ficou em aproximadamente 775 MiB para a árvore inteira. O instrumento não mede compressão, swap ou memória física exclusiva; a causa dessa queda não foi estabelecida. Os valores permanecem no conjunto e na dispersão. Não se interpreta essa queda como unload de Laya, liberação comprovada de buffers ou ausência de crescimento em sessão prolongada.
