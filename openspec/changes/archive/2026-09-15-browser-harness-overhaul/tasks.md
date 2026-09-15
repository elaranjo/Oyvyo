## 1. Conexão CDP Dinâmica e Gerenciamento Multi-Aba

- [x] 1.1 Atualizar `BrowserManager` em `src/core/browser_manager.ts` para suportar `attachToTab(tabId, targetDescriptor)` dinamicamente, permitindo chavear o target CDP em tempo de execução sem perder o cliente base. Verificar executando teste unitário de chaveamento de target.
- [x] 1.2 Integrar `switchToTab` em `src/main/tabs.ts` com o `BrowserManager` para notificar e chavear o target CDP imediatamente quando uma nova aba for selecionada. Verificar via logs de debug e checagem de target ativo.
- [x] 1.3 Implementar listeners de ciclo de vida de target (`Target.targetCreated`, `Target.targetDestroyed`) no `BrowserManager` para limpar referências quando abas forem fechadas. Verificar fechando aba ativa e checando desacoplamento limpo.

## 2. Sincronização e Esperas Reativas para SPAs

- [x] 2.1 Implementar `waitForNetworkIdle` no `BrowserManager`, monitorando eventos `Network.requestWillBeSent` e `Network.loadingFinished` com janela de silêncio de 500ms e timeout de 4s. Verificar com teste mockado de requisições pendentes.
- [x] 2.2 Implementar `waitForDomMutations` no `BrowserManager` injetando script com `MutationObserver` que detecta estabilidade de inserções/remoções no DOM por 200ms. Verificar com fixture HTML que adiciona nós assincronamente.
- [x] 2.3 Substituir o `waitForDomReady` em `src/ai/assistant_response.ts` pelo pipeline de sincronização composto (NetworkIdle + DomMutations + RAF stability). Verificar medindo o tempo de estabilização antes de capturar screenshots.

## 3. Percepção Visual Avançada (Set-of-Marks)

- [x] 3.1 Reescrever a função de injeção em `src/ai/visual_perception.ts` para percorrer recursivamente `shadowRoot` de elementos (Web Components) e coletar botões/inputs internos. Verificar em fixture contendo custom elements com shadow DOM aberto.
- [x] 3.2 Adicionar inspeção de `<iframe>` no `VisualPerceptionLayer`, computando o bounding box real somando o offset do frame pai no viewport principal. Verificar em fixture com iframe local.
- [x] 3.3 Implementar algoritmo de desvio espacial (anti-colisão) nos marcadores numéricos do SoM para evitar sobreposição de caixas em botões adjacentes. Verificar visualmente ou via asserção de posições de tags.

## 4. Consolidação do Mecanismo de Ações e Verificação Real

- [x] 4.1 Decomissionar e deletar `src/agents/browser_agent.ts` e seu teste unitário associado, removendo a importação e instanciação em `src/main.ts`. Verificar rodando `npm run typecheck` e `npm run test`.
- [x] 4.2 Expandir os tipos e execução do `ActionAgent` em `src/agents/action_agent.ts` com os novos comandos: `hover` (via `Input.dispatchMouseEvent` mouseMoved), `selectOption` (mudança em `<select>`) e teclas modificadoras. Verificar com testes unitários em `action_agent.test.ts`.
- [x] 4.3 Reformular `verifyCommand` em `src/ai/assistant_response.ts` para inspecionar mutações no DOM, atributos de acessibilidade (`aria-expanded`, classes ativas) e mudanças de visibilidade após cliques, reportando falha caso nada mude. Verificar com teste unitário de clique sem efeito.

## 5. Eliminação do `robotjs` e Hardening de Segurança

- [x] 5.1 Remover a dependência de execução do `robotjs` em `src/ai/ai_control_mode.ts` e `src/agents/action_agent.ts`, padronizando todo o input do assistente em eventos CDP nativos de viewport. Verificar executando ações web sem invocar drivers de SO.
- [x] 5.2 Remover a flag insegura `app.commandLine.appendSwitch('disable-web-security')` em `src/main.ts`. Verificar que a aplicação inicializa com o modelo de segurança e CORS nativos do Chromium intactos.
- [x] 5.3 Restringir a porta de remote debugging (`9336`) para binding estrito em `127.0.0.1`. Verificar que portas de rede externas não são expostas.

## 6. Unificação de Transporte (Migração WebSocket local para IPC)

- [x] 6.1 Implementar handlers de IPC no main process (`src/main/ipc.ts` e `chat.ts`) para envio de mensagens de chat, streaming de respostas e atualização de status, espelhando os métodos no `src/preload.ts`. Verificar invocação de chat via `ipcRenderer.invoke`.
- [x] 6.2 Atualizar `src/ui/App.tsx` e `src/ui/ChatPanel.tsx` para consumir o canal IPC em vez de abrir conexão WebSocket com `ws://127.0.0.1:9424`. Verificar envio e recebimento de mensagens na interface.
- [x] 6.3 Desativar o servidor WebSocket local por padrão em `src/main.ts`, mantendo a ponte apenas como cliente caso `YBYTU_REMOTE_WS` esteja explicitamente definido. Verificar boot da aplicação sem portas de socket locais abertas.

## 7. Suíte de Testes de Integração Real (E2E Harness)

- [x] 7.1 Criar mini-servidor de fixtures HTTP local em `src/tests/fixtures/` contendo páginas com botões, modais dinâmicos, iframes e SPAs. Verificar que as fixtures são servidas em porta efêmera nos testes.
- [x] 7.2 Implementar suíte de testes de integração real em `src/tests/integration/browser_harness.test.ts` conectando com um Chromium headless real sem mocks de CDP, validando ciclo de navegação, SoM e cliques reais. Verificar executando `npm run test`.
- [x] 7.3 Executar bateria completa de validação (`npm run typecheck`, `npm run lint` e `npm run test`) para assegurar 100% de conformidade e ausência de regressões. Verificar saída limpa sem erros.
