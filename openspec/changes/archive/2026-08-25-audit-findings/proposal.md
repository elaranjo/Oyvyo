## Why

Uma auditoria exaustiva do projeto (5 frentes paralelas + leitura direta de ~15 arquivos centrais) revelou que, embora a arquitetura central esteja sólida (IPC alinhado, ações implementadas, pipeline de chat multi-step funcional, i18n consistente), existem **funcionalidades "fantasma"** que parecem ativas mas não fazem nada, **código morto**, **inconsistências de transporte**, e **cobertura de testes muito baixa**. Este change captura TODOS os achados para que sejam resolvidos de forma rastreável.

## What Changes

- **Model backends**: `EmbeddedModels` é um backend fantasma (inicialização simulada, resposta hardcoded, sem `listModels`/`analyzeImage`). `OllamaClient` e `EmbeddedModels` não implementam formalmente `ModelClient` (castados via `as unknown as ModelClient`). `runAssistantInteraction` tipa clientes como `any` (duck-typing frágil).
- **AI control mode**: `AIControl` é inerte em runtime — `initVirtualDevices()` nunca é chamado, então `moveMouseRel`/`click`/`typeKey` são no-ops silenciosos. Contradição com CLAUDE.md: o código carrega `robotjs` real (input de sistema não-auditado), não é um stub puro.
- **Conexão CDP**: `createClientStub()` degrada silenciosamente para no-op quando CDP não conecta — toda a camada de agente/percepção roda e não faz nada sem erro visível.
- **Tabs**: `TabBar` nunca é populado — `tabs`/`activeTabId` em `NativeBrowserView` nunca são conectados a `getTabList`/`onTabsUpdated`.
- **Browser import**: Firefox e Safari sempre retornam `[]`; `history` nunca é populado (nem Chromium).
- **Ações**: redundância entre `BrowserAgent` (selector-based) e `ActionAgent` (proíbe selectores); código morto (`LocalModels.planActions`, `VisualPerceptionLayer.findMatchingElements`, `HumanInteraction.pasteText`, `AIControl.typeKey`); `checkCDP` sem branch real.
- **Main process**: `main.ts` é um blob de ~1790 linhas; circular-dep hack via `@ts-ignore`; IPC órfão exposto mas nunca usado pela UI; `update-plan`/`chat-response` enviados mas nunca ouvidos; `global.d.ts` declara `window.electron` que o preload não expõe; overlay BrowserView retido; auto-quit comentado.
- **UI**: toggle Embedded morto (`onToggleEmbeddedModels` nunca passado); ícones órfãos; itens do design system "A implementar".
- **Testes**: cobertura mínima (8 testes, 3 módulos); camadas centrais sem nenhum teste.

## Capabilities

### New Capabilities
- `model-backends`: Contrato `ModelClient` coerente entre Ollama/Anthropic/Gemini/Embedded; backend Embedded real ou removido da seleção.
- `ai-control-mode`: Comportamento do `AIControl`/HID — decidir entre auditar robotjs ou limpar o modo AI no-op.
- `browser-connection`: Falha visível quando CDP não conecta, em vez de no-op silencioso.
- `tab-management`: População real da `TabBar` a partir do estado de tabs do main process.
- `browser-import`: Importação de bookmarks Firefox/Safari e histórico Chromium.
- `action-execution`: Consolidação das duas estratégias de clique; remoção de código morto; `checkCDP` funcional.
- `main-process`: Quebra do blob `main.ts`; remoção de IPC órfão; consistência de transporte; correção de `global.d.ts`.
- `test-coverage`: Cobertura de testes para as camadas centrais sem teste.

### Modified Capabilities
<!-- Nenhuma capability existente em openspec/specs/ (diretório vazio). Todas as capabilities acima são novas. -->

## Impact

- **Código**: `src/ai/*` (embedded_models, model_client, ollama_client, ai_control_mode, local_models, visual_perception, human_interaction, assistant_response), `src/agents/*` (action_agent, browser_agent, action_queue), `src/core/browser_manager.ts`, `src/main.ts`, `src/preload.ts`, `src/global.d.ts`, `src/browserImporter.ts`, `src/ui/*` (NativeBrowserView, App, SettingsPanel, TabBar).
- **Dependências**: `@mlc-ai/web-llm` (EmbeddedModels — decidir uso real vs remoção), `robotjs` (AIControl — decidir auditoria vs remoção).
- **Sistemas**: pipeline de chat (WS 9424), IPC (25 canais), CDP (9336), persistência de settings/keys.
- **Testes**: `src/tests/*` — novos arquivos de teste para camadas sem cobertura.
