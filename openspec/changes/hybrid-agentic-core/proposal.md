## Why

A arquitetura atual do agente no Ybytu depende excessivamente de capturas de tela contínuas, visão computacional pesada e eventos de mouse no sistema operacional (via `robotjs`), gerando alta latência (2-5s por ação), consumo elevado de tokens e risco de falhas de interação. Além disso, as tarefas de orquestração do agente, triagem de modelos e memória competem por recursos no processo principal, quando deveriam operar em uma arquitetura desacoplada e escalável que preserve os investimentos já feitos em modelos locais (GGUF/Qwen3-VL), triagem System-1 (Laya) e a estabilidade da casca Chromium do Electron.

## What Changes

- **Camada Semântica de Interação Primária**: Introdução de automação baseada na Árvore de Acessibilidade (AX Tree) e CDP nativo (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`), relegando visão computacional (Qwen3-VL) e coordenadas de tela para fallback de resiliência.
- **Sistema de Memória do Agente em Camadas**:
  - `PageContext`: Memória incremental por aba com cache da árvore de elementos e mutações de DOM.
  - `L1 Working Memory`: Estado de curto prazo da tarefa em memória volátil.
  - `L2 Session Memory`: Checkpoints de navegação e decisões em SQLite local.
  - `L3 Semantic Memory`: Fatos de longo prazo e preferências em armazenamento semântico (Qdrant).
- **LLM Gateway Unificado**: Abstração unificada de providers (`trait`/`interface LlmProvider`) que isola fornecedores (OpenAI, Anthropic, Gemini, Ollama, Cloud Gateway), preservando e integrando o motor embutido (`EmbeddedModels` / Qwen3-VL) e o portão de decisão reflexivo System-1 (`DecisionGate` / Laya).
- **Núcleo de Alta Performance (Rust Core / Módulo Nativo)**: Estruturação do cérebro do agente (orquestrador, fila de ações, memória e parser semântico) preparado para execução nativa via NAPI-rs, mantendo a interface React enxuta e desacoplada.

## Capabilities

### New Capabilities
- `agent-memory-system`: Gerencia a hierarquia de memória do agente em 4 níveis (PageContext incremental, L1 Working RAM, L2 SQLite Session e L3 Qdrant Semantic) para minimizar chamadas redundantes e manter continuidade de contexto.
- `llm-gateway-runtime`: Fornece interface unificada para roteamento de modelos de linguagem e visão, integrando modelos locais GGUF, Ollama e provedores de nuvem sob um contrato comum com suporte a streaming, contagem de tokens e triagem System-1 via Laya.

### Modified Capabilities
- `action-execution`: Adiciona requisito de targeting semântico via Accessibility Tree e despacho via CDP Input antes de recorrer a Set-of-Marks visual ou mouse OS (`robotjs`).
- `page-understanding`: Adiciona requisito de extração incremental da Accessibility Tree (AX Tree) com cache por aba (`PageContext`), evitando reconstruções completas do DOM em cada ciclo de ação.

## Impact

- **Módulos Afetados**: `src/agents/action_agent.ts`, `src/ai/visual_perception.ts`, `src/ai/decision_gate.ts`, `src/ai/embedded_models.ts`, `src/core/browser_manager.ts`, `src/main.ts`.
- **APIs e Protocolos**: Integração direta com `webContents.debugger` do Electron para CDP nativo (`Accessibility`, `Input`, `DOM`).
- **Dependências**: Preservação de `@node-llama-cpp`, `@receptron/laya`, `better-sqlite3`; preparação para bindings nativos Rust (NAPI-rs).
- **Compatibilidade**: Totalmente retrocompatível com a UI em React existente e com a gestão de abas do navegador.
