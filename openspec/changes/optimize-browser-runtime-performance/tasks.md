## 1. Build de produção e medições

- [x] 1.1 Separar comandos de build dev/release com React production, minify, tree shaking e sourcemaps externos controlados; verificar bundle empacotado sem `react.development` e debug local preservado. Evidência: `npm run build:ui:dev` gerou bundle de 1.517.637 bytes com source map e runtime de desenvolvimento; `npm run build:ui:release` gerou bundle de 380.577 bytes, sem source map e sem `react.development`; build completo e smoke visual do app empacotado passaram em macOS arm64.
- [ ] 1.2 Medir tamanho de JS/CSS/asar, parse/start e regressão visual/funcional antes/depois; verificar relatório versionado com diferença e limites de bundle definidos.
- [ ] 1.3 Criar fixtures locais previsíveis de navegação, formulário, vídeo/chamada e histórico, sem dados reais; verificar harness executando no app empacotado sem conexão externa.
- [ ] 1.4 Definir máquinas/OS e procedimento frio/quente com repetições, dispersão e métricas main/renderer/GPU; verificar baseline reproduzível para 5, 15 e 30 abas. Evidência parcial: pacote macOS arm64 com asar hash `882a2e009557e267f589adb5699125d3424c1215159a69ea25eed5ba54fed5d1` executou três cold starts em cada cenário e mede CPU CDP, RSS/handles/processos do sistema; schema 2 separa RSS por papel OS e CPU por tipo Chromium. Startup 5-tab p95 de 3,561 ms e abertura p95 de 1,209 ms são outliers preservados. Falta procedimento warm e reprodução nativa Windows/Linux.
- [ ] 1.5 Instrumentar inicialização, primeira página, abrir/trocar/fechar abas, latência p50/p95, CPU/memória/handles e liberação pós-close; verificar trace agregado sem URL, credenciais ou conteúdo. Evidência parcial: `docs/performance/browser-runtime-darwin-arm64.json` schema 2 não registra URLs/conteúdo e contém p50/p95/desvio de startup/abas, CPU CDP por tipo Chromium, RSS por papel de processo e handles/processos durante idle e após fechar abas; pacote `app.asar` `882a2e009557e267f589adb5699125d3424c1215159a69ea25eed5ba54fed5d1`, três cold runs por cenário, gerado `2026-10-27T22:34:05.696Z`. CPU p50 foi 42.3%, 48.9%, 53.6%; RSS p50 foi 976.3, 1,901.0 e 3,194.1 MiB; handles pós-close 356/356/354. Os outliers de startup/abertura em 5 abas permanecem no dado; não se definiram budgets. Faltam reprodução Windows/Linux e traços de CPU/alocação dedicados.
- [ ] 1.6 Medir idle, vídeo/call e sessão prolongada com perfis e fechamento; verificar curvas de memória/CPU e artefato de baseline por plataforma.

## 2. Eliminar custos demonstrados no caminho interativo

- [ ] 2.1 Identificar no perfil de CPU/alocação os hotspots de startup e ações comuns, separar main, renderer e GPU; verificar flamegraph/medições que justificam cada otimização.
- [ ] 2.2 Reutilizar/fechar handles de `ProfileStorageFactory` e evitar abertura a cada `getSettings`; verificar contagem de handles estável após centenas de consultas e isolamento entre perfis.
- [ ] 2.3 Cachear settings de leitura frequente com invalidação transacional em mutação/importação/clear, evitando I/O síncrono por sugestão; verificar alteração refletida imediatamente e restart coerente.
- [ ] 2.4 Coalescer eventos de aba, consultas de nav state e mudanças de bounds/ResizeObserver por frame/revisão sem perder última atualização; verificar contagem de IPC/layout e seleção correta ao arrastar/redimensionar.
- [ ] 2.5 Impor orçamento/TTL de thumbnails e evitar capturar página inteira em toda parada de loading sem demanda, liberando dados em close; verificar memória estabiliza após abrir/fechar 30 abas e preview continua acessível.
- [ ] 2.6 Reduzir serialização/copias de snapshots e trabalhos pesados síncronos em main conforme perfil, sem perder confirmação de writes; verificar p95 de troca de abas e integridade após falha de disco.
- [ ] 2.7 Integrar histórico indexado/paginado da change de lifecycle e cancelar respostas obsoletas na UI; verificar busca/paginação na retenção máxima com aba responsiva.
- [ ] 2.8 Inspecionar operações de bookmarks com tamanhos comuns (dezenas/centenas) e corrigir regressões medidas; verificar importação e edição normal sem exigir benchmark de 10 mil itens como gate de release.

## 3. Orçamento e regressão

- [ ] 3.1 Comparar baseline e versão otimizada em todos os cenários usando mesmo hardware/metodologia, documentar p50/p95/variância, CPU, RAM e tamanho; verificar melhoria ou justificativa de trade-off registrada.
- [ ] 3.2 Definir budgets por plataforma a partir dos resultados e integrar benchmark determinístico de cenários comuns ao CI/release, com gatilho de investigação para ruído; verificar regressão simulada bloqueia gate aprovado.
- [ ] 3.3 Executar E2E instalado com vídeo/call, downloads, tabs e perfis após otimizações, junto de typecheck/lint/test/build e `openspec validate optimize-browser-runtime-performance --strict`; verificar comportamento e gates sem regressão.
- [ ] 3.4 Publicar instrução para repetir benchmarks e localizar capturas locais/sensíveis, mantendo somente métricas agregadas; verificar relatório não contém URLs de usuário.
