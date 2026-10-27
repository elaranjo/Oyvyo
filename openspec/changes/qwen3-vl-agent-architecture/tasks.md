## 1. Catálogo de Modelos Embarcados (Qwen3-VL 2B IQ4_XS)

- [x] 1.1 Atualizar `DEFAULT_EMBEDDED_MODELS` em `src/ai/embedded_models.ts` com a configuração do `Qwen3-VL-2B-Instruct` (GGUF IQ4_XS e mmproj correspondente) e verificar que `listModels` e verificação de integridade refletem o novo modelo.
- [x] 1.2 Configurar o limite estrito de `contextSize: 2048` na criação de contexto do `@node-llama-cpp` em `src/ai/embedded_models.ts` e verificar nos logs a contenção da alocação de KV-Cache.
- [x] 1.3 Implementar a rotina de descarregamento automático da memória (`unload()`) após 60 segundos de inatividade e o reset de histórico da sessão (`resetChatHistory()`) ao término de cada intervenção visual em `src/ai/embedded_models.ts`.

## 2. Laya System-1: Router de Intenção e Árbitro de Modalidade

- [x] 2.1 Adicionar a opção `escalate_to_visual` no gate `loop-recovery` e estruturar o gate de intenção rápida (Chat vs Automação) em `src/ai/decision_gate.ts` e verificar cobertura de testes em `src/tests/decision_client.test.ts`.
- [x] 2.2 Integrar o ramo `escalate_to_visual` no loop de execução em `src/ai/assistant_response.ts`, garantindo que falhas consecutivas no DOM invoquem o modelo visual em vez de abortar prematuramente.

## 3. Loop ReAct Atômico e Checklist Persistido

- [x] 3.1 Refatorar o limite de comandos por turno em `src/agents/agent_loop_runtime.ts` e `assistant_response.ts` para forçar o paradigma ReAct atômico (1 observação -> 1 ação -> 1 validação de evidência).
- [x] 3.2 Implementar a persistência do checklist de macro-metas (`SpecStep[]`) no storage interno do Electron, garantindo que o agente recupere a meta ativa fora da janela de contexto do LLM.

## 4. Mira de Precisão e Cliques Físicos via CDP

- [x] 4.1 Atualizar `src/agents/action_agent.ts` para priorizar eventos de mouse de hardware via CDP (`Input.dispatchMouseEvent` com `mousePressed` e `mouseReleased`) nas coordenadas `(x, y)` identificadas pelo Qwen3-VL ou Set-of-Marks.
- [x] 4.2 Implementar verificação de evidência imediata pós-clique e invalidação de coordenadas obsoletas após mutações de viewport em `src/agents/action_agent.ts`.

## 5. Tab Sleeper e Validação do Sistema

- [x] 5.1 Implementar a rotina de suspensão de abas inativas de segundo plano (*Tab Sleeper*) via `webContents.discard()` no processo principal (`src/main.ts` / gerenciador de abas) durante automações ativas.
- [x] 5.2 Executar a suíte de testes automatizados (`npm test`) e verificar que os fluxos de loop, decisão, execução de comandos e modelos compilam sem regressões.
