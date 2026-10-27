## Why

A arquitetura anterior do agente no navegador apresentava alta latência (1,5s a 3,5s por clique), alto consumo de VRAM e dependência de modelos de visão monolíticos pesados processando screenshots contínuos, além de concentrar lógica crítica de orquestração, filas de ação, memória e decisão dentro do processo principal em TypeScript/Electron. 

Para alcançar **velocidade brutal (< 150ms por ação)**, **assertividade matemática (100% de precisão de coordenadas)** e **blindagem arquitetural do core** — garantindo que o Electron seja apenas uma casca fina de apresentação descartável —, é necessário transferir toda a inteligência e orquestração do agente para o núcleo nativo em Rust (`crates/oyvyo-core`), adotar percepção primária via DOM/CDP com coordenadas nativas do Chrome, executar o loop de ações localmente com `Qwen2.5-Coder-1.5B` em JSON estrito com micro-raciocínio, e delegar o macro-planejamento de demandas ambíguas à nuvem sob demanda.

## What Changes

- **Transferência do Cérebro para o Rust (`crates/oyvyo-core`)**: Todo o estado da tarefa, máquina de estados do agente, fila de ações prioritárias, verificação de segurança, validação de esquemas e roteador de modelos passam a residir nativamente em Rust via NAPI-rs. O frontend Electron torna-se uma casca fina (dumb presentation shell) que apenas gerencia janelas e exibe a interface.
- **Laya Nativo Sempre Ativo (Zero-Config Core)**: O motor de triagem e decisão do Laya opera de forma contínua (24/7) diretamente no core do navegador, independentemente do agente estar aberto ou não, sem exigir qualquer configuração do usuário.
- **Percepção Primária DOM/CDP Nativa com Bounding Boxes Reais**: Eliminação do processamento visual contínuo como fonte primária de verdade. Extração via CDP e cálculo matemático de coordenadas (`getBoundingClientRect` / AXTree) diretamente pelo motor do Chromium, garantindo precisão milimétrica com latência de extração < 10ms e zero consumo de VRAM.
- **Loop de Execução Rápido com `Qwen2.5-Coder-1.5B` Local**: Ações rotineiras de navegação, cliques e digitação são processadas pelo `Qwen2.5-Coder-1.5B` local (quantizado em 4-bit) com saída JSON estrita e micro-raciocínio (`thought` conciso de 20-30 tokens), mantendo o tempo por ação abaixo de 150ms.
- **Escalonamento Inteligente para Nuvem e Suporte ao Ollama**: O Laya avalia a complexidade e ambiguidade da instrução. Pedidos abstratos ou com múltiplos critérios de trade-off acionam modelos em nuvem (Gemini, Claude, GPT-4o, DeepSeek Cloud ou Ollama via endpoint local/remoto/cloud). Se o modelo de nuvem não estiver configurado ou falhar, o Laya degrada graciosamente para planejamento local guiado por heurísticas em Rust com auxílio do modelo de reasoning.
- **Fallback Visual Sob Demanda com Carregamento Preguiçoso (Lazy Loading)**: O modelo visual especializado (< 1B a 2B) só é carregado na memória no momento em que o painel do agente for explicitamente aberto pelo usuário, atuando como ferramenta isolada apenas quando elementos não possuírem representação no DOM (ex.: `<canvas>`, WebGL).
- **Hierarquia de Memória em Rust**: Camadas L1 (Working Memory volátil), L2 (Session Memory com SQLite nativo) e L3 (Semantic Memory / embeddings) implementadas diretamente no crate Rust, sem overhead de garbage collector no Node.js.

## Capabilities

### New Capabilities
- `rust-agentic-runtime`: Motor nativo em Rust (`crates/oyvyo-core`) responsável pela máquina de estados do agente, fila de ações, memória em camadas (L1/L2/L3), verificação de consentimento e coordenação do loop de execução autônomo desacoplado do Electron.

### Modified Capabilities
- `action-execution`: Substitui o targeting exclusivamente visual por targeting primário via DOM Nativo/CDP com coordenadas matemáticas do Chromium, mantendo o fallback visual via micro-VLM apenas quando o DOM não contiver o alvo.
- `page-understanding`: Transfere a normalização, filtragem, pontuação semântica e ranqueamento de nós da árvore de acessibilidade (AXTree) e DOM para o módulo nativo em Rust.
- `model-backends`: Adiciona suporte ao loop de execução ultra-rápido com `Qwen2.5-Coder-1.5B` local, ao roteamento sob demanda para macro-planejadores em nuvem (quando configurados) e ao grounder visual leve de fallback.

## Impact

- **Código Afetado**: `crates/oyvyo-core`, `src/core/native_core_bridge.ts`, `src/core/agentic_core.ts`, `src/agents/action_agent.ts`, `src/agents/agent_loop_runtime.ts`, `src/ai/llm_gateway.ts`, `src/ai/page_understanding_service.ts`, `src/main.ts`.
- **Dependências**: Expansão das dependências em `crates/oyvyo-core/Cargo.toml` (ex.: `rusqlite`, `tokio`, `serde_json`, `regex`), mantendo a ponte NAPI-rs de alto desempenho.
- **Desacoplamento**: Se o frontend Electron for substituído no futuro por Tauri, Wry ou um daemon de linha de comando, 100% da inteligência e automação permanecerão preservadas no Rust.
