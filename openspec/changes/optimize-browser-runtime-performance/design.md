## Context

Ver `proposal.md` e deltas em `specs/`. `build:ui` não define production/minify; artefato inspecionado contém React development. Settings abre handles repetidos, histórico filtra/ordena em memória e thumbnails criam data URLs sem limite claro. O teste sintético com 10 mil favoritos detectou custo quadrático mas não representa a carga típica; decisões de release precisam de medições de app instalado.

## Goals / Non-Goals

**Goals:** tornar bundle realmente de produção; instrumentar e reduzir latência/memória/CPU em sessões comuns; fixar budgets baseados em baseline medido e hardware declarado. **Non-Goals:** gate de 10 mil favoritos, refatoração sem perfil de gargalo ou telemetria remota da navegação do usuário.

## Decisions

1. **Dois builds explicitamente diferentes.** Dev conserva sourcemap/watcher; release define `NODE_ENV=production`, minify, dead-code elimination, chunks controlados e mapa externo protegido. Verificar conteúdo final do asar, não apenas comando de build. Comparar size/gzip/parse/start antes e depois do upgrade de dependências.
2. **Harness real e baseline estatístico.** Rodar app empacotado em hardware documentado, processos separados (main/renderer/GPU), rede local previsível e fixtures de mídia/formulário; 5/15/30 abas, startup frio/quente, abrir/trocar/fechar, idle, vídeo/chamada, várias horas de uso, perfis e recuperação. Amostrar p50/p95 e dispersão; repetir após mudanças. Fixar budget por plataforma após baseline e identificar variações do ambiente; regressão do benchmark é sinal de investigação e gate quando excede orçamento aprovado.
3. **Instrumentação sem conteúdo.** Medir eventos com `performance.mark`, processo de Electron, tamanho de bundle, latência de IPC, heap/memória total, CPU e contagem de views/handles; evitar URL, perfil e dados de página em traces. Captura manual de perfis CPU/memória só em fixtures locais.
4. **Correções orientadas ao perfil.** Reutilizar e fechar handles de settings; substituir leitura síncrona repetida por cache com invalidação e persistência atômica. Coalescer bounds/ResizeObserver/eventos de UI, evitar O(tabs) redundante. Limitar thumbnails por memória/tamanho/tempo e liberar em close/hidden; reduzir serialização e carregar sob demanda. Tratar história com paginação/índice da change de lifecycle; impedir flush pesado no main e confirmar commits antes de limpar dirty flag. Benchmarks de favoritos 10k continuam teste de estresse optativo.
5. **Aceitação ligada ao usuário.** Teste em Electron real mede resultado visível, não apenas custo de função pura; budget e plataforma são versionados como artefato de release. Otimização que aumenta consumo em cenário comum exige comparação e justificativa.

## Risks / Trade-offs

- [Benchmark ruidoso por rede/OS] → fixtures locais, aquecimento controlado, múltiplas amostras e métricas por processo.
- [Cache troca frescor por velocidade] → invalidação em toda mutação de settings/history, testes de dois perfis e restart.
- [Suspensão agressiva quebra mídia] → só descartar recursos inativos demonstrados pelo perfil, nunca aba com chamada/áudio/captura ativa.
- [Minificação altera comportamento] → suite de fluxos reais no artefato de produção e source maps fora do instalador público.

## Migration Plan

Registrar baseline no commit anterior às otimizações e congelar metodologia; ligar build production, aplicar correções por gargalo, medir novamente e integrar budgets à matriz final. Reverter cada otimização independente se causar regressão funcional; manter medições para comparar release posterior.
