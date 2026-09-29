## Context

A arquitetura prévia do Oyvyo concentrava grande parte da inteligência (gerenciamento de contexto, triagem do modelo, hierarquia de memória, fila de ações e prompts) no processo Node.js/TypeScript do Electron. Além disso, a estratégia de percepção dependia de marcações visuais injetadas e chamadas pesadas de visão computacional, impactando o tempo de resposta e o consumo de VRAM.

Para atingir **latência < 150ms**, **assertividade de 100% nas coordenadas** e **blindagem do core**, transferimos todo o domínio do agente para Rust (`crates/oyvyo-core`), reduzindo o Electron a uma camada fina de casca visual e ponte de I/O.

## Goals / Non-Goals

**Goals:**
- **Núcleo 100% Nativo em Rust**: Migrar a máquina de estados do agente, fila de ações, memória L1/L2/L3, validação de segurança e regras de roteamento para o crate `oyvyo-core`.
- **Percepção DOM/CDP com Precisão Matemática**: Extrair nós interativos com coordenadas calculadas pelo próprio Chromium (`getBoundingClientRect`), gerando IDs numéricos diretos (`target_id`) e centro $[x, y]$ exato sem inferência de imagem no caminho crítico.
- **Loop de Execução com Qwen2.5-Coder-1.5B**: Integrar o modelo local via API padronizada (Ollama / llama.cpp / vLLM) com validação JSON estrita e micro-raciocínio (`thought` curto < 30 tokens).
- **Escalonamento Inteligente para Nuvem**: Usar o motor do Laya para detectar pedidos abstratos ou de múltiplos critérios e delegar o macro-planejamento a um modelo de nuvem (Gemini, Claude, GPT-4o, DeepSeek Cloud).
- **Fallback Visual Sob Demanda**: Ativar micro-modelos visuais (< 1B a 2B) exclusivamente como ferramenta isolada quando o elemento alvo não existir no DOM (ex.: canvas/jogos/webgl).
- **Desacoplamento Total do Frontend**: Garantir que o Electron atue estritamente como casca (apenas despacha IPC e eventos do Chromium). Se o frontend for substituído por Tauri ou Wry, o core permanece inalterado.

**Non-Goals:**
- Substituição imediata do Electron por Tauri/Wry nesta fase (o objetivo é isolar e blindar a arquitetura interna em Rust para que a substituição de casca seja trivial no futuro).
- Criação de um motor de renderização próprio (continua-se utilizando o Chromium via CDP).

## Decisions

### Decisão 1: Arquitetura Modular do Crate Rust (`crates/oyvyo-core`)
O código em Rust será estruturado em módulos com responsabilidades isoladas:
1. `src/state`: Máquina de estados do ciclo de vida da tarefa (`Idle`, `Planning`, `Executing`, `WaitingApproval`, `Paused`, `Completed`, `Failed`).
2. `src/action`: Fila de comandos de ação priorizados (`Click`, `Type`, `Scroll`, `Navigate`, `VisualFallback`), validação de segurança e checagem de consentimento.
3. `src/memory`: 
   - `L1 Working Memory`: Histórico volátil de passos em RAM.
   - `L2 Session Memory`: Checkpoints da sessão persistidos via `rusqlite` embutido.
   - `L3 Semantic Memory`: Índice vetorial/léxico de preferências e histórico de longo prazo.
4. `src/dom`: Parser da AXTree e DOM, limpeza de ruído, cálculo de coordenadas centrais e scoring de relevância semântica.
5. `src/router`: Motor de decisão System-1 do Laya para classificação de intenção (Chat vs. Automação Local vs. Escalonamento em Nuvem).
6. `src/napi_exports`: Interface NAPI-rs com tipos fortemente validados exportados para o Node.js.

*Alternativa considerada:* Manter a fila de ações e memória em TypeScript e apenas o scoring em Rust.  
*Razão da escolha:* Manter em TypeScript deixaria o core amarrado ao Electron e geraria sobrecarga de GC no Node.js; colocar em Rust isola todo o cérebro.

### Decisão 2: Percepção DOM Nativa + Coordenadas de Layout (0ms GPU)
Em vez de desenhar marcadores na tela e rodar modelos de visão em cada frame:
1. Um script de extração injetado via CDP captura nós interativos (`button`, `input`, `a`, `select`, etc.) com seus retângulos delimitadores (`getBoundingClientRect`).
2. O Rust normaliza e atribui IDs compactos: `[1] Input "Pesquisar" | [2] Botão "Buscar"`.
3. O centro exato da caixa `[x = left + width/2, y = top + height/2]` é pré-calculado.
4. O modelo local recebe apenas a lista textual filtrada e responde `{"action": "click", "target_id": 2}`.

*Alternativa considerada:* Set-of-Marks visual com VLM contínuo.  
*Razão da escolha:* O DOM nativo tem latência de ~5ms, assertividade de 100% nas coordenadas e zero consumo de VRAM.

### Decisão 3: Loop Local com `Qwen2.5-Coder-1.5B` e Micro-Raciocínio
Para balancear velocidade (< 150ms) e capacidade analítica em modelos pequenos:
1. O schema JSON força a chave `"thought"` antes da ação:
   ```json
   {
     "thought": "Critério é o menor preço. Elemento [4] possui valor R$ 49,90. Clicando em [4].",
     "action": "click",
     "target_id": 4
   }
   ```
2. Isso evita que modelos de raciocínio profundo (ex.: R1) gastem 300 tokens de devaneio a cada clique, garantindo velocidade máxima e alta assertividade de escolha.

*Alternativa considerada:* DeepSeek-R1-1.5B no loop principal.  
*Razão da escolha:* O R1 adiciona 2 a 4 segundos de pensamento em cada clique simples, inviabilizando navegação fluida.

### Decisão 4: Escalonamento para Nuvem via Laya & Fallback Local Resiliente
1. **Laya Sempre Ativo no Core (Zero Config)**: O motor de triagem e decisão do Laya opera 24/7 integrado ao núcleo nativo do navegador, sem exigir configuração manual pelo usuário.
2. **Escalonamento Flexível (Nuvem ou Ollama)**: Quando uma meta possui alta abstração, múltiplos critérios ou pesquisa aberta, o Laya pode acionar provedores de nuvem convencionais (Gemini, Claude, OpenAI, DeepSeek Cloud) ou instâncias do **Ollama** (seja rodando localmente, em servidor remoto ou via Ollama Cloud).
3. **Degradação Graciosa Garantida**: Se o provedor de nuvem não estiver configurado, estiver inacessível ou falhar, o Laya não bloqueia a execução: degrada graciosamente para planejamento local guiado por heurísticas em Rust em conjunto com o modelo de raciocínio local (`Qwen2.5-Coder-1.5B`).

*Alternativa considerada:* Bloquear ou falhar caso a nuvem esteja indisponível.  
*Razão da escolha:* Garantir resiliência e operação 100% offline se o usuário preferir ou a conexão oscilar.

### Decisão 5: Fallback Visual com Carregamento Preguiçoso (Lazy Loading)
1. **Carregamento sob Abertura do Painel**: O micro-modelo visual (< 1B a 2B) só é carregado na memória no momento em que o usuário abre o painel lateral do agente. Durante o uso padrão do navegador com o painel fechado, o consumo de VRAM para visão é estritamente zero.
2. **Uso como Ferramenta Isolada**: Se o executor local identificar que o elemento não existe no DOM (ex.: elemento dentro de `<canvas>` ou gráfico interativo), emite a ação `visual_ground(description)`.
3. O Laya captura um único screenshot e aciona o modelo visual (ShowUI-2B, UI-TARS-2B ou BrowserVLM).
4. As coordenadas $[x, y]$ retornadas são usadas para o clique e a imagem é imediatamente descartada da VRAM.

## Risks / Trade-offs

- **[Risco: Elementos dinâmicos do DOM mudam antes do clique]**  
  *Mitigação:* O Rust valida se as dimensões do elemento no CDP permanecem inalteradas antes do envio do clique; se houver mutação brusca de layout, solicita refresh imediato do snapshot (< 5ms).
- **[Risco: Sobrecarga na serialização NAPI-rs entre Node e Rust]**  
  *Mitigação:* As chamadas transmitem apenas identificadores inteiros e comandos atômicos; payloads grandes de AXTree são compactados e parseados diretamente no Rust via serde.
- **[Risco: Provedor em nuvem indisponível, sem chave de API ou com falha de rede]**  
  *Mitigação:* O Laya degrada graciosamente e automaticamente para heurísticas locais implementadas em Rust combinadas com o modelo de raciocínio local, assegurando continuidade da tarefa sem falhas críticas.

## Migration Plan

1. **Fase 1: Expansão do Crate Rust (`oyvyo-core`)**: Implementar módulos `state`, `action`, `memory`, `dom` e `router` com testes unitários nativos em Rust (`cargo test`).
2. **Fase 2: Conexão NAPI-rs e Bridge TypeScript**: Atualizar `NativeCoreBridge` e `AgenticCore` para delegar ciclo de vida e fila de ações ao binário nativo compilado.
3. **Fase 3: Script de Extração DOM/CDP com Coordenadas**: Injetar extração matemática de nós interativos com coordenadas via CDP.
4. **Fase 4: Roteador de Modelos (Local Coder + Cloud Escalation + Visual Tool)**: Integrar o cliente local do `Qwen2.5-Coder-1.5B` com JSON estruturado e conectar a chamada de escalonamento para nuvem.
5. **Fase 5: Validação e Limpeza**: Remover lógica legada de visão contínua no processo Node e validar a suíte de testes de ponta a ponta.
