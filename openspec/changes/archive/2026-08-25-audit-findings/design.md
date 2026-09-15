## Context

Ver proposal.md — Why. O projeto tem arquitetura central sólida (IPC alinhado, ações implementadas, pipeline de chat multi-step, i18n consistente), mas com funcionalidades "fantasma" (EmbeddedModels, AIControl, createClientStub), código morto, inconsistência de transporte, e cobertura de testes mínima. Este design cobre as decisões técnicas para resolver os 8 capabilities.

## Goals / Non-Goals

**Goals:**
- Definir um contrato `ModelClient` uniforme e um destino claro para o backend Embedded.
- Resolver a contradição do `AIControl`/robotjs (auditar vs remover).
- Tornar a falha de conexão CDP visível.
- Popular a `TabBar` com tabs reais.
- Completar a importação de browser (Firefox/Safari/histórico).
- Consolidar a estratégia de clique e remover código morto.
- Modularizar `main.ts` e limpar a superfície IPC.
- Elevar a cobertura de testes das camadas centrais.

**Non-Goals:**
- Não implementar drivers HID reais (uinput/IOHIDFamily/ViGEm) — isso exige revisão de segurança separada e offline.
- Não redesenhar a arquitetura de tabs/BrowserView do zero.
- Não adicionar novos backends de modelo.
- Não mudar o vocabulário de ações existente além da consolidação de clique.

## Decisions

### D1. Backend Embedded: implementar inferência real com @node-llama-cpp
**Decisão: A — Implementar inferência real com `@node-llama-cpp`.** Investigação confirmou que `@mlc-ai/web-llm` **não roda no main process Electron** (requer WebGPU, que só existe no renderer; sem fallback CPU; APIs browser-only). A decisão do usuário foi usar **`@node-llama-cpp`** — LLM nativa Node que roda no main process sem WebGPU. `EmbeddedModels` passa a: `initialize()` real (carregar modelo GGUF), `generate()` real (inferência in-process), `listModels()` (modelos locais disponíveis), e `analyzeImage()` quando o modelo suportar visão. Implementar `ModelClient` formalmente. A dependência `@mlc-ai/web-llm`/`@mlc-ai/web-tokenizers` pode ser removida se não usada em outro lugar.

**Constraints confirmadas do @node-llama-cpp (v3.20.0):**
- **ESM-only** — o projeto é CommonJS, então usar `Function('return import("node-llama-cpp")')()` para carregar (evita o tsc transpilar `import()` para `require()`).
- **`build: "never"`** no `getLlama()` — obrigatório em Electron (não assumir build tools no runtime).
- **`listModels()` não tem API nativa** — escanear o diretório de modelos configurado por `*.gguf`.
- **`analyzeImage()` não existe no v3 estável** (multimodal é v4 beta). Como `analyzeImage?` é opcional na interface, **não o implementamos** — o pipeline já degrada para texto-só quando `analyzeImage` não é função (ver `local_models.ts:187`). (Decisão pós-Oracle: omitir o método em vez de stub throwing, para evitar screenshot desperdiçado no caminho de visão.)
- **Modelo único reutilizado** — uma instância `Llama` app-wide; `loadModel({modelPath})` aponta para um `.gguf`.

### D2. AIControl/robotjs: auditar e ativar
**Decisão: A — Auditar e ativar robotjs.** Revisão de segurança do input de sistema, chamar `initVirtualDevices()` de fato no bootstrap (após consentimento), e atualizar a documentação (CLAUDE.md/README) para refletir que HID real via robotjs está ativo. O modo AI passa a ter efeito real. Manter o aviso de que drivers nativos (uinput/IOHIDFamily/ViGEm) ainda requerem revisão separada.

#### Revisão de segurança — robotjs (task 2.1)

**O que o robotjs faz.** `AIControl` em `src/ai/ai_control_mode.ts` carrega `robotjs` via `require('robotjs')` em `initVirtualDevices()` e o usa para input de sistema real: `moveMouseRel` (movimenta o cursor do SO via `getMousePos`/`moveMouse`), `click` (`mouseClick`) e `typeKey` (`keyTap`). Isso opera no nível do sistema operacional, não dentro do navegador.

**Riscos.**
- Pode controlar o sistema fora da janela do browser (movimentar cursor, clicar e digitar em qualquer aplicativo do SO).
- Não é sandboxed: tem o mesmo privilégio do processo Electron.
- Sem consentimento explícito, permitiria que um modelo (ou código comprometido) agisse no sistema sem o usuário saber.
- Dependência nativa compilada por plataforma; falha de carregamento é possível e tratada com fallback para `robot = null` (métodos viram no-op).

**Mitigações.**
- `initVirtualDevices()` só é chamado no bootstrap após o usuário ligar o toggle "Enable AI Control" e confirmar explicitamente via modal; o consentimento fica registrado em `/logs/consent-*.json`.
- O modo AI só opera quando o usuário liga o toggle; o padrão é `USER`.
- Se o `require('robotjs')` falhar, o `AIControl` degrada para no-op (métodos checam `if (!this.robot) return`).
- Os métodos reais não executam sem o toggle ativo.

**Escopo.** robotjs é input de sistema real (mouse/teclado via SO) e está ativo após consentimento. Isso é **distinto** dos drivers nativos `uinput` (Linux), `IOHIDFamily` (macOS) e `ViGEm` (Windows), que continuam **não implementados** e exigem revisão de segurança separada e offline.

### D3. Falha de conexão CDP visível
Substituir `createClientStub()` (no-op silencioso) por um estado de erro explícito. Expor o estado de conexão à UI (indicador conectado/desconectado). O `checkCDP` ganha execução real reportando esse estado.

### D4. TabBar populada
Conectar `NativeBrowserView` a `getTabList`/`onTabsUpdated`/`onTabUpdated` (já emitidos pelo main). Remover o comentário placeholder. `createTab`/`switchTab`/`closeTab` passam a ter efeito real.

### D5. Estratégia de clique única
**Decisão: A — Set-of-Marks canônico.** `clickId` é a única estratégia de targeting. `BrowserAgent` migra de selectors para `clickId`/coords. Remover a política conflitante; `BrowserAgent.click`/`type`/`waitFor` passam a usar a percepção visual.

### D6. Modularização de main.ts
Extrair em módulos coesos:
- `src/main/settings.ts` — settingsCache, persistência, coerceSettings, broadcast.
- `src/main/tabs.ts` — ciclo de vida de tabs (create/switch/close).
- `src/main/chat.ts` — handleChatInput e pipeline.
- `src/main/ipc.ts` — registro de handlers IPC.
- `src/main/bootstrap.ts` — orquestração de inicialização.

### D7. Transporte consistente
**Decisão: Manter WebSocket como transporte único de chat/settings.** Remover os canais Electron `update-plan`/`chat-response` que não têm listener no renderer. O WebSocket (9424) é o transporte canônico de chat/settings; IPC permanece para controle de browser/tabs/import.

### D8. Código morto
Remover `LocalModels.planActions`, `VisualPerceptionLayer.findMatchingElements`, `HumanInteraction.pasteText`, `AIControl.typeKey` (sem callers). Remover IPC órfão (`setBounds`, `openDevTools`, `closeDevTools`, `show`, `hide`, `getTabMessages`, `addTabMessage`, `clearTabMessages`, `getAgentStatus`, `runBrowserActions`, `onTabUpdated`) ou conectá-los.

### D9. Cobertura de testes
Adicionar testes para as camadas centrais. Prioridade: `ActionAgent`, `ActionQueue`, `BrowserManager`, `VisualPerceptionLayer`, `HumanInteraction`, `main.ts` (chat/IPC). Usar mocks de CDP (como já feito em `browser_agent.test.ts`).

## Risks / Trade-offs

- [Remover Embedded da seleção] → Usuários que dependem de modelos in-process perdem a opção temporariamente. Mitigação: documentar como trabalho futuro; manter a dependência `@mlc-ai/web-llm` no package.json.
- [Ativar robotjs] → Input de sistema real fora do browser; risco se sem consentimento. Mitigação: ativar somente após consentimento explícito; toggle "Enable AI Control" default `USER`; registrar consentimento em `/logs/consent-*.json`; drivers nativos (uinput/IOHIDFamily/ViGEm) seguem não-implementados e exigem revisão separada.
- [Modularizar main.ts] → Risco de regressão no bootstrap. Mitigação: refactor incremental com testes; manter comportamento observável idêntico.
- [Consolidar estratégia de clique] → `BrowserAgent` pode perder robustez em elementos sem marca visual. Mitigação: garantir que `clickId` cobre os casos de `BrowserAgent`.
- [Remover IPC órfão] → Algum caller externo (ex.: script) pode depender. Mitigação: verificar callers antes de remover; manter canais com uso legítimo.

## Migration Plan

1. **Fase 1 (baixo risco)**: remover código morto, IPC órfão, `global.d.ts` incorreto; tornar falha CDP visível; popular TabBar.
2. **Fase 2 (decisões resolvidas)**: implementar web-llm real (D1), auditar/ativar robotjs (D2), consolidar estratégia de clique (D5).
3. **Fase 3 (refactor)**: modularizar `main.ts`; consolidar transporte (D7).
4. **Fase 4 (testes)**: adicionar cobertura para camadas centrais.
5. **Fase 5 (import)**: completar Firefox/Safari/histórico.

Rollback: cada fase é independente e reversível via git; nenhuma fase muda o contrato IPC de forma irreversível.

## Open Questions

Nenhuma — todas as decisões (D1, D2, D5, D7) foram resolvidas com o usuário.
