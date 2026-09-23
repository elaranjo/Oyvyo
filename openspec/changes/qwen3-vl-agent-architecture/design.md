## Context

O Aether Browser possui um stack de IA embarcada composto por `@node-llama-cpp` (v3.20.0) e `@receptron/laya` (v0.1.2). Atualmente, o pipeline de automação gera batches de até 10 comandos por rodada em `assistant_response.ts`, o que gera desvios em páginas dinâmicas. Além disso, cliques sintéticos via `element.click()` falham frequentemente em SPAs com `isTrusted` e Shadow DOM, enquanto o modelo visual legado (`Qwen2-VL-2B`) carece de resolução fina para telas densas. Veja `proposal.md` para a motivação completa.

## Goals / Non-Goals

**Goals:**
- Integrar o `Qwen3-VL-2B-Instruct-GGUF` (IQ4_XS da Unsloth) no catálogo de modelos embarcados.
- Estabelecer o ciclo ReAct atômico (1 observação -> 1 ação -> 1 verificação) orientado por checklist persistido no SQLite interno do Electron.
- Priorizar cliques físicos nativos via CDP (`Input.dispatchMouseEvent`) usando coordenadas `[x, y]` preditas pela visão.
- Posicionar o Laya como triagem inicial (chat vs automação), guardrail de segurança e árbitro de modalidade (`escalate_to_visual`).
- Garantir consumo estável em máquinas de 8 GB de RAM mediante janela de contexto limitada (2048 tokens), suspensão de abas inativas (*Tab Sleeper*) e descarregamento efêmero do modelo.

**Non-Goals:**
- Não implementar quantizações sub-4-bit (como UD-IQ3_XXS), preservando a calibração de mira espacial do modelo.
- Não substituir o Laya em tarefas de System-1; ele continua como classificador de alta velocidade e baixo consumo de CPU.
- Não forçar inferência de visão para operações puramente textuais quando o DOM resolver em milissegundos.

## Decisions

### Decisão 1: Qwen3-VL 2B (IQ4_XS) como Modelo de Visão e Ação
- **Opção escolhida**: `unsloth/Qwen3-VL-2B-Instruct-GGUF` com quantização `IQ4_XS` (~4.25 bpw) e projetor multimodal `mmproj`.
- **Racional**: O Qwen3-VL traz treinamento nativo para agentes de interface gráfica (OS e Web) e raciocínio espacial, além de OCR dinâmico de alta fidelidade para fontes pequenas e tabelas densas, superando o Qwen2-VL e o UI-TARS 2B SFT legado. O IQ4_XS mantém 98%+ da acurácia com pegada de ~1.5 GB total de RAM.
- **Alternativas consideradas**:
  - *UI-TARS 2B SFT*: Baseado na geração Qwen2 anterior, com OCR mais frágil em páginas densas.
  - *Qwen3-VL 8B*: Inviável para inferência em CPUs comuns de notebook (latência de 8-14s por screenshot).
  - *UD-IQ3_XXS*: Economizaria 300 MB, mas causaria jitter de coordenadas e erro de mira do cursor.

### Decisão 2: Ciclo ReAct Atômico (1-Passo-por-Turno) com Checklist Persistido
- **Opção escolhida**: O modelo gera apenas 1 ação atômica por ciclo. O plano global de macro-metas é quebrado e armazenado no SQLite interno do Electron (`SpecStep[]`).
- **Racional**: Evita o "drift" acumulado de executar 5 a 10 comandos em páginas que sofrem re-renderização assíncrona. O modelo só recebe a submeta ativa e o screenshot atual, eliminando a dependência de janelas de contexto longas.
- **Alternativas consideradas**:
  - *Batch Planning (Legado)*: Produzia falhas em cascata quando o primeiro clique abria um modal ou alterava a URL.

### Decisão 3: Cliques Físicos via CDP (`Input.dispatchMouseEvent`)
- **Opção escolhida**: Disparo de pares `mousePressed` e `mouseReleased` em coordenadas absolutas de tela `(x, y)` calculadas pelo modelo de visão ou Set-of-Marks.
- **Racional**: Frameworks modernos (React, Vue) utilizam synthetic events e inspecionam `event.isTrusted`. Cliques de hardware do Chromium via CDP são indistinguíveis de cliques humanos e não quebram em Shadow DOM ou overlays.
- **Alternativas consideradas**:
  - *`element.click()` via script*: Falhava silenciosamente em diversos componentes web modernos.

### Decisão 4: Laya como Árbitro de Modalidade (`escalate_to_visual`)
- **Opção escolhida**: Adicionar o ramo `escalate_to_visual` no `loop-recovery` do `DecisionGate`.
- **Racional**: Quando o caminho rápido de DOM falhar consecutivamente ou encontrar elementos não interativos via script, o Laya (em 30ms) decide se deve acionar o Qwen3-VL para destravar a tela visualmente, em vez de abortar prematuramente.
- **Alternativas consideradas**:
  - *Abortamento imediato*: Deixava o agente vulnerável a qualquer modal ou banner não mapeado.
  - *Visão em 100% dos passos*: Deixaria a navegação lenta na CPU de notebooks comuns.

### Decisão 5: Governança de Recursos para Máquinas de 8 GB de RAM
- **Opção escolhida**: Três pilares de contenção de memória:
  1. *Context Window Pinned*: `contextSize` cravado em 2.048 tokens no `@node-llama-cpp`, economizando até 800 MB de KV-Cache.
  2. *Tab Sleeper*: Chamada a `webContents.discard()` para hibernar abas inativas do Chromium durante automações ativas (libera 500 MB a 1 GB de RAM).
  3. *Ciclo Efêmero com Reset de Turno*: `session.resetChatHistory()` a cada intervenção visual e `embeddedModels.unload()` após 60s de inatividade.
- **Racional**: Garante que o consumo total do sistema operacional + navegador + IA permaneça abaixo de 6.5 GB em máquinas com 8 GB de RAM física.

## Risks / Trade-offs

- **[Latência de inferência de visão na CPU]** → *Mitigação*: Operações continuam priorizando o DOM rápido quando possível; o Qwen3-VL é invocado pontualmente para mira de clique, desempate e desbloqueio, com screenshots redimensionados para 1024x768.
- **[Tempo de download inicial do modelo GGUF]** → *Mitigação*: Download assíncrono em segundo plano com suporte a retomada (`.partial`), verificação de SHA-256 e emissão de eventos de progresso na UI de settings.
- **[Aba hibernada que o usuário deseje acessar]** → *Mitigação*: O Electron restaura e recarrega a aba automaticamente assim que o usuário clica nela na barra de abas.
