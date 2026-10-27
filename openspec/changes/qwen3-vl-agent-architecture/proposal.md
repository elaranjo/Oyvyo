## Why

O agente de automação web atual sofre com dois gargalos críticos: (1) a perda de sincronia ("drift") gerada por planejar múltiplos comandos (até 10) antecipadamente sem re-observar o estado a cada clique, e (2) a imprecisão de cliques simulados via JavaScript puro em páginas modernas (React, Shadow DOM, eventos com verificação `isTrusted`). Além disso, manter modelos pesados residentes sem controle rigoroso de contexto compromete máquinas populares com 8 GB de RAM.

Esta mudança introduz uma arquitetura de agente unificada e ultraleve baseada no **Qwen3-VL 2B (IQ4_XS)** para percepção visual e mira de coordenadas físicas via CDP, com ciclo ReAct atômico (1 ação por vez) sincronizado com checklist persistido no SQLite do Electron, orquestração por System-1 via Laya (router de intenção, guardrail e árbitro de modalidade) e governança agressiva de memória (limite de 2048 tokens de contexto, Tab Sleeper e ciclo de vida efêmero).

## What Changes

- **Qwen3-VL 2B Instruct GGUF (IQ4_XS)**: Atualização do catálogo de modelos embarcados (`embedded_models.ts`) para adotar o `unsloth/Qwen3-VL-2B-Instruct-GGUF` (IQ4_XS) com suporte nativo a agentes de interface e OCR fino em páginas densas.
- **Cliques Físicos de Hardware via CDP**: Priorização de disparos nativos de mouse (`Input.dispatchMouseEvent`) com coordenadas exatas `[x, y]` preditas pelo modelo visual sobre eventos sintéticos de JS.
- **Ciclo ReAct Atômico (1-Passo-por-Turno)**: Migração do loop de execução em lote em `assistant_response.ts` para um ciclo estrito: `Observação -> Thought -> 1 Ação -> Validação -> Próximo Passo`.
- **Checklist Persistido no SQLite do Electron**: Manutenção da lista de macro-metas no storage interno do navegador fora da janela de contexto do LLM, evitando alucinações e perda de memória de trabalho.
- **Laya como Router de Intenção e Árbitro de Modalidade**:
  - Triagem imediata na entrada: direciona bate-papo para Nuvem e automação para o agente local.
  - Guardrail de segurança para ações arriscadas (pagamentos, credenciais, mutações críticas).
  - Árbitro no loop recovery: avalia se falhas no DOM justificam escalação pontual para o motor visual (`escalate_to_visual`).
- **Governança Estrita para Dispositivos de 8 GB de RAM**:
  - KV-Cache travado em 2.048 tokens estritos no `@node-llama-cpp`, economizando até 800 MB de RAM.
  - *Tab Sleeper*: Suspensão automática de abas de segundo plano (`webContents.discard()`) durante a operação ativa do agente.
  - Ciclo de vida efêmero com descarregamento automático da memória (`unload()`) após 60s de inatividade.
  - Reset de histórico e contexto do modelo visual (`resetChatHistory()`) ao término de cada intervenção.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `model-backends`: Atualiza o catálogo embarcado para suportar o `Qwen3-VL-2B-Instruct-GGUF` (IQ4_XS da Unsloth), fixa limite estrito de 2048 tokens de contexto e implementa ciclo de vida efêmero com descarregamento automático.
- `agent-loop-runtime`: Adiciona suporte a execução ReAct atômica passo-a-passo baseada em checklist persistido fora do contexto, comutação dinâmica de modalidade de recuperação via Laya e integração com o Tab Sleeper.
- `action-execution`: Consolida a priorização de coordenadas físicas de clique via CDP (`Input.dispatchMouseEvent`) calculadas pelo modelo de visão sobre cliques sintéticos de script.

## Impact

- **Modelos e Dependências**: O catálogo de modelos embarcados passa a baixar os artefatos do Qwen3-VL 2B (GGUF base IQ4_XS + mmproj). Utiliza o `@node-llama-cpp` já instalado.
- **Runtime do Agente**: `src/ai/assistant_response.ts`, `src/agents/agent_loop_runtime.ts` e `src/ai/decision_gate.ts` têm seus fluxos de loop e recovery expandidos para suportar ReAct atômico e o novo ramo de comutação visual.
- **Processo Principal e Abas**: `src/main.ts` e gerenciamento de abas ganham a rotina de *Tab Sleeper* (`webContents.discard()`) acionada durante execuções do agente.
- **Desempenho**: Redução drástica da pegada de RAM (~1.5 GB total em execução ativa, 0 MB em repouso), viabilizando navegação autônoma em notebooks com 8 GB de RAM e CPUs sem GPU dedicada.
