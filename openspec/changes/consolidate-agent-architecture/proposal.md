## Why

O caminho de produção já usa o sidecar Rust, mas implementações TypeScript antigas, dependências substituídas e uma entrada WebSocket opcional ainda tornam ambígua a autoridade do agente. A limpeza aprovada deve preservar a execução atual e tornar documentação e evidências de desempenho compatíveis com o que o navegador realmente faz.

## What Changes

- Remover `AgenticCore`, `LlmGateway`, clientes Node e módulos de memória/inferência antigos sem consumidores necessários, junto às dependências substituídas.
- Extrair os helpers de execução, parsing e contratos ainda usados de `assistant_response.ts`; retirar sua orquestração antiga e consumidores exclusivamente legados.
- Retirar a promessa de memória semântica/vetorial/Qdrant não implementada, preservando experiências verificadas e persistência Rust usadas em produção.
- Renomear `LayaCoreRouter` como classificador heurístico, sem alterar o serviço ONNX Laya.
- Reclassificar o benchmark com mocks como teste sintético, sem apresentá-lo como evidência de latência real abaixo de 50 ms.
- **BREAKING**: retirar o WebSocket direto de ações se o inventário confirmar ausência de consumidor necessário; preservar o chat IPC e o executor autorizado pelo runtime.
- Preservar DOM-first, visão sob demanda e Laya permanente quando instalado; não modificar instalação ou seleção de modelos.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `agent-loop-runtime`: um único caminho de produção e nenhuma entrada legada direta de ações sem autorização do runtime.
- `test-coverage`: distinguir teste sintético de evidência real de desempenho e manter cobertura dos helpers extraídos e do caminho ativo.

## Impact

TypeScript/Electron em `src/ai`, `src/agents`, `src/core`, `src/main`, exemplos e testes; roteador e estruturas de memória sem consumidores nos crates Rust; `package.json` e lockfile; documentação ativa e tarefas de migração relacionadas. A change não implementa os gaps adicionais de consentimento de screenshots, classificação contextual de risco, defesa contra prompt injection ou recuperação durável após reinício.
