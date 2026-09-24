## 1. Camada de Interação CDP & Accessibility Tree (AX Tree)

- [x] 1.1 Implementar extrator de Árvore de Acessibilidade (`AccessibilityTreeExtractor`) via CDP (`Accessibility.getFullAXTree`) com poda de nós redundantes e mapeamento de bounding boxes (`DOM.getBoxModel`), verificando com testes unitários de extração.
- [x] 1.2 Implementar despachador de eventos de entrada nativos (`CdpInputDispatcher`) com suporte a cliques calculados no centro do elemento (`Input.dispatchMouseEvent`) e digitação (`Input.dispatchKeyEvent`).
- [x] 1.3 Atualizar o resolvedor de alvos do `ActionAgent` para priorizar nós semânticos da AX Tree, mantendo o fallback para Set-of-Marks visual e `robotjs` em elementos não mapeáveis.
- [x] 1.4 Adicionar testes automatizados validando a emissão de cliques e digitação via CDP sem invocação do cursor do sistema operacional.

## 2. Sistema de Memória em Quatro Camadas

- [x] 2.1 Implementar `PageContextManager` com cache incremental da árvore semântica por aba, sincronizado com eventos de ciclo de vida e mutações de DOM do navegador.
- [x] 2.2 Implementar a camada `WorkingMemoryL1` para armazenar o plano atual, fila de ações ativas e histórico imediato de passos em memória volátil, com método de descarte ao término da tarefa.
- [x] 2.3 Implementar a camada `SessionMemoryL2` em SQLite local para persistência transacional de checkpoints de tarefas, sumários de páginas e histórico de decisões do agente.
- [x] 2.4 Integrar o cliente da camada `SemanticMemoryL3` (Qdrant) para recuperação de contexto de longo prazo sob demanda, sem consultas desnecessárias a cada ciclo de ação.
- [x] 2.5 Adicionar testes de unidade cobrindo o ciclo de vida e retenção de contexto entre as quatro camadas de memória.

## 3. LLM Gateway & Preservação de Modelos Locais e Laya

- [x] 3.1 Criar a interface uniforme `LlmGateway` e tipos de requisição/resposta com suporte a streaming, métricas de latência e contagem de tokens.
- [x] 3.2 Adaptar o cliente de modelos locais embarcados (`EmbeddedModels` / Qwen3-VL com `node-llama-cpp`) para implementar o contrato do `LlmGateway`, preservando download de pesos e descarregamento por inatividade.
- [x] 3.3 Conectar o portão de decisão rápida System-1 (`DecisionGate` com `@receptron/laya`) no fluxo de entrada de mensagens, garantindo que intenções de conversa não ativem inspeção de DOM ou agentes de automação.
- [x] 3.4 Implementar os adaptadores de provedores de nuvem (Gemini, Anthropic, OpenAI) e Ollama sob o contrato do `LlmGateway`.
- [x] 3.5 Criar testes unitários para o roteamento do `LlmGateway` e validação do portão Laya System-1.

## 4. Núcleo Modular e Preparação para Rust Core (NAPI-rs)

- [x] 4.1 Desacoplar a orquestração do agente e a fila de ações em módulos puros de domínio, garantindo que a UI React atue exclusivamente como cliente de exibição e eventos.
- [x] 4.2 Criar o scaffold de pacote nativo Rust (`crates/ybytu-core`) com NAPI-rs para exportação de rotinas de alta performance (normalização da AX Tree e cálculo de relevância semântica).
- [x] 4.3 Configurar script de build e fallback limpo em TypeScript caso o módulo binário nativo não esteja presente no ambiente de compilação.
- [x] 4.4 Executar testes de integração end-to-end do pipeline completo (triagem Laya → extração AX Tree → execução CDP Input → persistência SQLite).
