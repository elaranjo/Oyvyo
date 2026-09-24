## Context

O Ybytu possui atualmente um ecossistema robusto em Electron e TypeScript, com suporte a modelos locais GGUF via `@node-llama-cpp`, portão reflexivo System-1 via `@receptron/laya` e automação de interface via `robotjs` e capturas visuais. A motivação deste design (conforme detalhado em `proposal.md`) é eliminar a latência e o custo excessivo de tokens causados pela dependência de screenshots a cada passo, desacoplar a computação pesada do agente e introduzir uma hierarquia de memória eficiente.

## Goals / Non-Goals

**Goals:**
- Priorizar automação semântica determinística via Árvore de Acessibilidade (AX Tree) e CDP nativo (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`), com latência inferior a 50ms por ação mecânica.
- Manter visão computacional (`Qwen3-VL`) e emulação de mouse físico (`robotjs`) como camadas de fallback para canvas, mapas e interfaces não-semânticas.
- Estruturar a hierarquia de memória em 4 camadas (`PageContext` incremental, L1 RAM volátil, L2 SQLite persistente, L3 Qdrant semântico).
- Criar a abstração `LlmGateway` unificando modelos locais (GGUF), Ollama e provedores de nuvem, preservando o portão de decisão rápida Laya.
- Preparar o núcleo do agente para execução nativa via NAPI-rs sem quebrar a estabilidade de empacotamento do Electron nem a interface React.

**Non-Goals:**
- Não reescrever o navegador do zero para Rust + CEF puro (evitando a armadilha de FFI instável e quebra de empacotamento).
- Não substituir a UI React por frameworks gráficos nativos de desktop.
- Não abandonar nem descontinuar o catálogo de modelos locais GGUF nem a integração com Laya.

## Decisions

### Decisão 1: Arquitetura Híbrida Progressiva (Electron + Rust Core via NAPI-rs) em vez de Reescrita CEF
- **Decisão**: Manter o Electron para o gerenciamento de janelas, abas (`WebContentsView`) e ciclo de vida do Chromium, enquanto o cérebro do agente (orquestrador, filas, memória e parsers) é desacoplado em uma camada de alta performance (preparada para Rust via NAPI-rs).
- **Racional**: O Chromium é responsável por 90% do consumo de memória em qualquer browser. O CEF não tem bindings oficiais nem estáveis em Rust e exigiria embutir outro Chromium apenas para rodar a UI React. O Electron já entrega CDP nativo via `webContents.debugger` com zero overhead.
- **Alternativas consideradas**:
  - *Rust + CEF puro*: Rejeitado devido à complexidade insustentável de C++ FFI, fragilidade em atualizações upstream e perda do ecossistema `@receptron/laya`.
  - *Tauri v2 com WRY*: Rejeitado categoricamente pela incompatibilidade de automação entre WKWebView (macOS) e WebView2 (Windows).

### Decisão 2: Accessibility Tree (CDP) como Motor Primário de Interação
- **Decisão**: A percepção primária usará `Accessibility.getFullAXTree` via CDP. O agente localiza o elemento pelo papel e nome acessível, obtém as coordenadas da caixa delimitadora (`DOM.getBoxModel`) e emite eventos de entrada nativos (`Input.dispatchMouseEvent`).
- **Racional**: Reduz o tempo de interação de 3-5 segundos para menos de 50 milissegundos e consome até 95% menos tokens em comparação ao envio de screenshots full-page para LLMs de visão.
- **Alternativas consideradas**:
  - *Injeção direta de scripts no DOM (`document.querySelector`)*: Menos confiável em SPAs com Shadow DOM ou canvas fechado.
  - *Visão pura contínua*: Mantida exclusivamente como fallback resiliente.

### Decisão 3: Hierarquia de Memória em 4 Camadas
- **Decisão**:
  1. `PageContext`: Estrutura volátil em RAM mantida por aba, atualizada incrementalmente por eventos de mutação do CDP.
  2. `L1 Working Memory`: Contexto da tarefa corrente em execução (RAM).
  3. `L2 Session Memory`: Histórico, checkpoints e decisões em SQLite local (`better-sqlite3`).
  4. `L3 Semantic Memory`: Banco vetorial (Qdrant) acionado apenas para preferências de longo prazo e conhecimento semântico transversal.
- **Racional**: Evita buscas vetoriais pesadas e reconstruções redundantes de prompt para cada ação trivial do agente.

### Decisão 4: LLM Gateway com Preservação de Laya e Modelos GGUF
- **Decisão**: Interface comum `LlmGateway` com suporte a streaming, contagem de tokens e roteamento por custo/capacidade.
- **Racional**: Isola os componentes de negócios dos SDKs de terceiros. Mantém o Laya como filtro prévio (System-1) que decide se o comando exige automação antes de invocar o LLM.

## Risks / Trade-offs

- **[Risco] Páginas complexas com milhares de nós na AX Tree gerando overhead de serialização**  
  → *Mitigação*: Implementar filtragem e poda na árvore, mantendo apenas nós acionáveis (botões, inputs, links, regiões semânticas) e descartando containers estruturais inertes.
- **[Risco] Desalinhamento de coordenadas em páginas com scroll dinâmico ou animações CSS**  
  → *Mitigação*: Validar o bounding box imediatamente antes do despacho de clique e acionar a verificação visual pós-ação (`VisualVerificationResult`).
- **[Risco] Complexidade de compilação cruzada do módulo nativo Rust (NAPI-rs)**  
  → *Mitigação*: Desenvolver a arquitetura com interfaces limpas em TypeScript e módulo NAPI-rs opcional/progressivo, garantindo que o navegador continue compilando e executando mesmo em ambientes de desenvolvimento sem toolchain Rust instalada.
