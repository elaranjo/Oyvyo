## Why

O bundle de produção inclui React em modo development e ainda não existe uma linha de base reproduzível de inicialização, responsividade e memória do navegador real. Há também trabalho síncrono e cópias de dados potencialmente caros nas rotas de UI, histórico, settings e capturas.

## What Changes

- Construir renderer de produção com React production, otimização de bundle e sourcemaps externos controlados; comparar artefatos e comportamento com o modo de desenvolvimento.
- Medir o app instalado em cenários representativos de 5, 15 e 30 abas, navegação, troca, vídeo/chamada, idle, sessões longas e fechamento, em plataformas e máquinas definidas.
- Instrumentar tempo de inicialização/primeira página, latência p50/p95, CPU, memória por processo e liberação de recursos sem coletar conteúdo de páginas.
- Corrigir gargalos demonstrados em settings/handles, atualização de UI e bounds, snapshots, histórico e thumbnails; limitar cache e mover processamento pesado para fora do caminho interativo quando necessário.
- Usar casos extremos como diagnóstico separado, não como requisito de aprovação de release por si só; estabelecer limites a partir da linha de base e regredir automaticamente cenários comuns.

## Capabilities

### New Capabilities

- `browser-runtime-performance`: responsividade mensurável do app instalado, orçamento de recursos para usos comuns e ausência de trabalho desnecessário no caminho interativo.

### Modified Capabilities

- `browser-history`: consulta/persistência que continuam utilizáveis no limite configurado de retenção, sem bloquear a navegação nem perder registros por excesso de tamanho.

## Impact

- Scripts de build/UI, `App.tsx`, componentes de abas, `src/main/tabs.ts`, settings, snapshots, history store/SQLite, telemetria local de benchmark e harness de Electron empacotado.
- Benchmarks devem ser repetidos após atualização das bibliotecas e mudanças no ciclo de vida; preservação de privacidade e ausência de mudanças de produto não solicitadas.
