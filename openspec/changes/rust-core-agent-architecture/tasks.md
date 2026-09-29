## 1. Rust Core Engine Expansion (`crates/oyvyo-core`)

- [x] 1.1 Configurar dependências em `crates/oyvyo-core/Cargo.toml` (`rusqlite`, `serde`, `serde_json`, `regex`, `thiserror`) e verificar compilação bem-sucedida via `cargo check`
- [x] 1.2 Implementar tipos e modelos de domínio (`crates/oyvyo-core/src/types.rs`) para nós da árvore DOM, coordenadas matemáticas, comandos de ação e snapshots de estado, verificando com testes unitários em Rust
- [x] 1.3 Implementar máquina de estados finita do agente (`crates/oyvyo-core/src/state.rs`) com estados `Idle`, `Planning`, `Executing`, `WaitingApproval`, `Paused`, `Completed` e `Failed`, verificando transições válidas e rejeição de inválidas com `cargo test`
- [x] 1.4 Implementar fila de ações atômicas com priorização e checagem de segurança (`crates/oyvyo-core/src/action.rs`) para comandos `click`, `type`, `scroll`, `navigate` e `visual_ground`, verificando com testes unitários
- [x] 1.5 Implementar sistema de memória nativo em Rust (`crates/oyvyo-core/src/memory.rs`) cobrindo L1 (RAM volátil de curto prazo), L2 (persistência de sessão em SQLite local via `rusqlite`) e L3 (memória semântica básica), verificando operações CRUD e checkpoints com `cargo test`
- [x] 1.6 Implementar normalização, filtragem de nós invisíveis e ranqueamento semântico de nós DOM (`crates/oyvyo-core/src/dom.rs`) com pré-cálculo do centro de bounding boxes `(x, y)`, verificando com `cargo test`
- [x] 1.7 Implementar classificador de intenção e motor Laya em Rust (`crates/oyvyo-core/src/router.rs`) sempre ativo no core (zero config) para distinguir comandos operacionais diretos vs. metas abstratas com múltiplos critérios, verificando com testes unitários
- [x] 1.8 Expor contratos NAPI-rs completos em `crates/oyvyo-core/src/lib.rs` exportando o runtime do agente e compilar o binário nativo `.node` sem avisos ou erros

## 2. Percepção DOM Nativa e Bounding Boxes Matemáticas

- [x] 2.1 Criar script otimizado de extração DOM (`src/scripts/extract_dom_snapshot.ts`) que coleta nós interativos visíveis e coordenadas matemáticas via `getBoundingClientRect` em menos de 5ms
- [x] 2.2 Integrar o script de extração ao pipeline CDP em `src/ai/accessibility_tree.ts` e `src/ai/page_understanding_service.ts`, transferindo o payload para o parser nativo em Rust
- [x] 2.3 Validar que cada elemento clicável recebe um `target_id` indexado único associado a coordenadas centrais `[x, y]` pré-calculadas
- [x] 2.4 Implementar detecção de mutações de layout e invalidação atômica de IDs obsoletos ao navegar ou alterar a página

## 3. Loop de Execução Local com Qwen2.5-Coder-1.5B

- [x] 3.1 Configurar perfil de inferência rápida para `Qwen2.5-Coder-1.5B` em `src/ai/ollama_client.ts` e backends locais com suporte a `response_format` JSON estrito
- [x] 3.2 Implementar schema de prompt de ação que exige a chave de micro-raciocínio `"thought"` (20 a 30 tokens) antes da ação e do `target_id`
- [x] 3.3 Conectar a saída do modelo ao validador nativo em Rust (`oyvyo-core`), com re-tentativa imediata e prompt de auto-correção caso o formato JSON seja violado
- [x] 3.4 Validar em teste automatizado que o ciclo completo de decisão e geração de ação local executa em menos de 150ms

## 4. Escalonamento Inteligente para Nuvem (Cloud Escalation) & Suporte Ollama

- [x] 4.1 Configurar o Laya nativo 24/7 para detectar metas abstratas e acionar provedores em nuvem ou Ollama (local/cloud) para macro-planejamento
- [x] 4.2 Integrar os clientes de nuvem e Ollama (`src/ai/llm_gateway.ts`, `gemini_client.ts`, `anthropic_client.ts`, `openai_client.ts`, `ollama_client.ts`) para decompor metas ambíguas em sub-metas operacionais objetivas
- [x] 4.3 Conectar o retorno do macro-planejador à memória L1 em Rust, instruindo o executor local `Qwen2.5-Coder-1.5B` a realizar as ações atômicas correspondentes
- [x] 4.4 Implementar degradação graciosa em Rust: caso o provedor de nuvem/Ollama falhe ou não esteja configurado, o Laya recorre a heurísticas nativas em Rust combinadas com o modelo de reasoning local

## 5. Ferramenta de Fallback Visual com Carregamento Preguiçoso

- [x] 5.1 Implementar despachante de ferramenta visual (`src/ai/visual_grounding_tool.ts`) com carregamento preguiçoso ativado estritamente pela abertura do painel do agente
- [x] 5.2 Conectar captura de frame único via `Page.captureScreenshot` no CDP apenas quando a ação `visual_ground` for solicitada pelo executor local
- [x] 5.3 Assegurar o descarte imediato da imagem após o retorno das coordenadas visuais $[x, y]$, garantindo que o histórico do LLM de raciocínio permaneça 100% textual
- [x] 5.4 Validar a chamada de fallback em página de teste contendo elementos interativos dentro de `<canvas>` sem nós semânticos no DOM

## 6. Desacoplamento do Frontend Electron e Blindagem da Ponte Nativa

- [x] 6.1 Expandir `src/core/native_core_bridge.ts` com tipagem estrita para todos os novos métodos exportados pelo `oyvyo-core` em Rust
- [x] 6.2 Refatorar `src/core/agentic_core.ts` e `src/agents/action_agent.ts` para transferir o gerenciamento de estado, memória e fila para o Rust, atuando apenas como despachantes CDP
- [x] 6.3 Limpar lógica de negócios e cálculos de estado em `src/main.ts`, deixando o processo Electron focado exclusivamente no gerenciamento de janelas, abas e IPC
- [x] 6.4 Atualizar `src/ui` (React) para consumir o stream de eventos emitido pelo runtime nativo sem conter qualquer regra de orquestração do agente

## 7. Verificação, Benchmarks e Qualidade

- [x] 7.1 Executar a suíte de testes em Rust via `cargo test --manifest-path crates/oyvyo-core/Cargo.toml` e validar aprovação de 100% dos testes
- [x] 7.2 Executar testes de integração em TypeScript via `npm run test` cobrindo o fluxo ponta a ponta do agente e a ponte nativa
- [x] 7.3 Executar `npm run typecheck` e `npm run lint` no projeto e corrigir eventuais inconsistências de tipagem ou lint
- [x] 7.4 Realizar benchmark de latência e uso de memória demonstrando o tempo por ação abaixo de 150ms e estabilidade no consumo de VRAM
