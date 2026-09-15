## 1. Model Backends — contrato ModelClient e web-llm real

- [x] 1.1 Fazer `OllamaClient` implementar formalmente `ModelClient` (adicionar `analyzeImage` ou declarar ausência tipada) e verificar `npm run typecheck` passa sem `as unknown as ModelClient`
- [x] 1.2 Fazer `EmbeddedModels` implementar formalmente `ModelClient` (chat/generate/listModels/analyzeImage) e verificar `npm run typecheck` passa sem type assertion
- [x] 1.3 Implementar `EmbeddedModels.initialize()` real com `@node-llama-cpp` (carregar modelo GGUF de verdade) e verificar que carrega um modelo real, não simula sucesso
- [x] 1.4 Implementar `EmbeddedModels.generate()` real (inferência in-process via @node-llama-cpp) e verificar que retorna resposta do modelo, não texto hardcoded
- [x] 1.5 Implementar `EmbeddedModels.listModels()` e `analyzeImage()` (quando o modelo suportar visão) e verificar que o provider-list-models e a análise de página funcionam com embedded
- [x] 1.6 Trocar o tipo `any` de `ollamaClient`/`localModels` em `runAssistantInteraction` por `ModelClient` tipado e verificar `npm run typecheck` passa
- [x] 1.7 Adicionar teste de `EmbeddedModels` (initialize/generate) e verificar `npm run test` passa

## 2. AI Control Mode — auditar e ativar robotjs

- [x] 2.1 Revisar segurança do uso de `robotjs` (input de sistema) e documentar o escopo/riscos no design ou docs
- [x] 2.2 Chamar `aiControl.initVirtualDevices()` no bootstrap de `main.ts` (após consentimento) e verificar que `this.robot` é inicializado em runtime
- [x] 2.3 Atualizar CLAUDE.md/README para refletir que HID real via robotjs está ativo (remover a afirmação de que é stub puro) e verificar docs consistentes
- [x] 2.4 Garantir que o modo AI (`move`/`click`) reporte erro visível se robotjs não inicializar, em vez de no-op silencioso, e verificar comportamento observável
- [x] 2.5 Adicionar teste de `AIControl` (getMode/setMode/initVirtualDevices com robotjs mockado) e verificar `npm run test` passa

## 3. Browser Connection — falha CDP visível

- [x] 3.1 Substituir `createClientStub()` por estado de erro explícito e verificar que o app reporta CDP indisponível em vez de no-op
- [x] 3.2 Expor o estado de conexão CDP à UI (indicador conectado/desconectado) e verificar que a UI reflete mudanças de estado
- [x] 3.3 Implementar execução real do comando `checkCDP` (reportar estado real) e verificar que retorna o estado da conexão
- [x] 3.4 Adicionar teste de `BrowserManager` (connect/retry/evaluate) e verificar `npm run test` passa

## 4. Tab Management — TabBar populada

- [x] 4.1 Conectar `NativeBrowserView` a `getTabList`/`onTabsUpdated`/`onTabUpdated` e remover o comentário placeholder, e verificar que a TabBar exibe tabs reais na inicialização
- [x]  Verificar que `createTab`/`switchTab`/`closeTab` têm efeito real na UI (criar/trocar/fechar refletidos na TabBar) e verificar comportamento observável

## 5. Browser Import — Firefox/Safari/histórico

- [x] 5.1 Implementar `importFirefoxBookmarks()` lendo places.sqlite e verificar que retorna bookmarks reais de um perfil Firefox
- [x] 5.2 Implementar `importSafariBookmarks()` lendo Bookmarks.plist e verificar que retorna bookmarks reais de um perfil Safari
- [x] 5.3 Popular o campo `history` para browsers Chromium e verificar que o histórico é retornado na importação
- [x] 5.4 Adicionar teste de `browserImporter` (detectBrowsers/importChromiumBookmarks) e verificar `npm run test` passa

## 6. Action Execution — estratégia única e código morto

- [x] 6.1 Migrar `BrowserAgent.click`/`type`/`waitFor`/`scroll` de selectors para `clickId`/coords (Set-of-Marks canônico) e verificar que `browser_agent.test.ts` passa
- [x] 6.2 Remover código morto (`LocalModels.planActions`, `VisualPerceptionLayer.findMatchingElements`, `HumanInteraction.pasteText`, `AIControl.typeKey`) e verificar `npm run typecheck` passa sem referências quebradas
- [x] 6.3 Adicionar teste de `ActionAgent` (comandos e roteamento por modo) e verificar `npm run test` passa
- [x] 6.4 Adicionar teste de `ActionQueue` (serialização/retry) e verificar `npm run test` passa

## 7. Main Process — modularização e superfície IPC

- [x] 7.1 Extrair settings/keys de `main.ts` para `src/main/settings.ts` e verificar `npm run typecheck` + comportamento de persistência preservado
- [x] 7.2 Extrair ciclo de vida de tabs de `main.ts` para `src/main/tabs.ts` e verificar `npm run typecheck` + tabs funcionam
- [x] 7.3 Extrair pipeline de chat de `main.ts` para `src/main/chat.ts` e verificar `npm run typecheck` + chat funciona ponta a ponta
- [x] 7.4 Extrair registro de handlers IPC de `main.ts` para `src/main/ipc.ts` e verificar `npm run typecheck` + todos os canais ainda respondem
- [x] 7.5 Remover canais Electron `update-plan`/`chat-response` (sem listener) e verificar que o chat ainda flui via WebSocket
- [x] 7.6 Remover IPC órfão (`setBounds`, `openDevTools`, `closeDevTools`, `show`, `hide`, `getTabMessages`, `addTabMessage`, `clearTabMessages`, `getAgentStatus`, `runBrowserActions`, `onTabUpdated`) e verificar que nenhum caller real quebra
- [x] 7.7 Corrigir `global.d.ts` (remover `window.electron` que o preload não expõe; alinhar à superfície real) e verificar `npm run typecheck` passa
- [x] 7.8 Corrigir o leak do overlay BrowserView (destruir webContents ao remover) e verificar que toggles de busy não acumulam memória
- [x] 7.9 Adicionar teste de `main.ts` (pipeline de chat e handlers IPC) e verificar `npm run test` passa

## 8. Test Coverage — camadas centrais

- [x] 8.1 Adicionar teste de `VisualPerceptionLayer` (markInteractiveElements/getElementById) e verificar `npm run test` passa
- [x] 8.2 Adicionar teste de `HumanInteraction` (moveMouse/click/typeText/scrollSmooth) e verificar `npm run test` passa
- [x] 8.3 Adicionar teste de `LocalModels` (analyzePageContent) e verificar `npm run test` passa
- [x] 8.4 Adicionar teste de model clients (Ollama/Anthropic/Gemini) e verificar `npm run test` passa
- [x] 8.5 Adicionar teste de `preload` (superfície electronBrowser) e verificar `npm run test` passa
- [x] 8.6 Adicionar teste de i18n (t/availableLocales/fallback) e verificar `npm run test` passa
- [x]  Verificar que `npm run test` roda verde sem testes `.skip`/`.only`

## 9. UI — toggle Embedded e ícones

- [x] 9.1 Conectar `onToggleEmbeddedModels` no App (passar para SettingsPanel) e verificar que o toggle tem efeito real no backend
- [x] 9.2 Remover ícones órfãos do registry (sun/moon, camera, history, search, etc.) ou conectá-los a features, e verificar que `Icon.tsx` regenera sem quebrar
