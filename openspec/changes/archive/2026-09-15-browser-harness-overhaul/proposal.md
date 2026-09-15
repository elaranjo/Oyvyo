## Why

Uma auditoria aprofundada do harness do navegador (camada de percepção, conexão CDP, emulação de input, orquestração de abas e verificação de ações) identificou que a aplicação opera em maturidade nível Alpha (2/5). Existem falhas arquiteturais críticas que impedem o funcionamento autônomo confiável:
1. O `BrowserManager` conecta ao primeiro target do Chromium e nunca se retargeta para a aba ativa quando o usuário alterna abas (`switchToTab`), deixando o agente operando em uma aba fantasma.
2. A verificação de ações (`verifyCommand`) é ilusória, declarando sucesso para qualquer clique sem mudança de URL, sem checar mutações no DOM ou estado da página.
3. A percepção visual (Set-of-Marks) é cega a Shadow DOM e iframes, além de sofrer com sobreposição de marcadores e falta de sincronização em SPAs (onde `document.readyState === 'complete'` é inútil).
4. O `AIControl` com `robotjs` gera inconsistência de coordenadas de tela vs viewport e riscos de segurança desnecessários no ambiente desktop do usuário.
5. Flags de segurança perigosas (`--disable-web-security`) estão ativas, e o transporte é desnecessariamente fragmentado entre IPC e WebSocket local.
6. A suíte de testes é 100% mockada, sem validação contra um navegador real.

Esta mudança reestrutura o harness do navegador para nível de produção, resolvendo a totalidade dos pontos fracos diagnosticados.

## What Changes

- **Active Tab CDP Binding**: `BrowserManager` passa a ser ciente de abas (`tabId`), conectando e chaveando dinamicamente a sessão CDP para a aba atualmente ativa (`switchToTab`), além de monitorar o ciclo de vida dos targets (`Target.attachedToTarget` / `Target.targetCreated`).
- **Eliminação do `AIControl` (robotjs) e Código Órfão**: Decomissionamento definitivo de `robotjs` da execução web em favor de CDP Input de alta precisão (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`). Remoção do módulo órfão `BrowserAgent` em favor do `ActionAgent` consolidado. (**BREAKING**)
- **Percepção Visual Aprofundada (Shadow DOM + Iframes)**: Reescrita do script injetado de Set-of-Marks para percorrer recursivamente `element.shadowRoot` e frames filhos acessíveis (`contentDocument`), com deduplicação de tags e ajuste anti-colisão de marcadores.
- **Sincronização Avançada para SPAs**: Implementação de waiters reais no `BrowserManager`: `waitForNetworkIdle` (sem requisições ativas por 500ms), `waitForMutationSilence` (estabilização de mutações no DOM) e observação de transições de layout antes da captura de tela e marcação visual.
- **Verificação Real de Comandos (`verifyCommand`)**: A verificação pós-ação passa a medir mutações no DOM, mudanças de atributos (como `aria-expanded`, classes ativas), visibilidade de novos elementos ou mudanças de texto, em vez de assumir sucesso cego para cliques.
- **Expansão do Vocabulário de Ações**: Suporte a hover/mouseEnter, seleção de dropdowns (`<select>`), drag-and-drop, teclas modificadoras e atalhos (`Ctrl+A`, `Escape`, `Tab`), e controle de abas pelo próprio agente.
- **Hardening de Segurança e Unificação de Transporte**: Remoção de `--disable-web-security`, isolamento de portas e migração das mensagens de chat/status para IPC nativo do Electron (`contextBridge`), eliminando a porta TCP/WebSocket `9424` para operações locais.
- **Harness de Testes de Integração Real**: Criação de suíte de testes de integração com Chromium/CDP real rodando contra fixtures HTML locais, sem depender unicamente de mocks sintéticos.

## Capabilities

### New Capabilities
- `browser-harness-synchronization`: Mecanismos de sincronização reativa (NetworkIdle, DOM MutationObserver e estabilidade de layout) substituindo sleeps arbitrários e `readyState`.
- `visual-grounding-expansion`: Suporte a Shadow DOM, iframes e prevenção de sobreposição de marcadores no Set-of-Marks.
- `browser-security-hardening`: Remoção de switches de segurança desabilitados, restrição de portas de depuração e unificação de transporte via Electron IPC.

### Modified Capabilities
- `browser-connection`: Conexão CDP dinâmica vinculada à aba ativa selecionada, com retargeting automático e rastreamento de ciclo de vida de páginas.
- `action-execution`: Vocabulário de ações expandido (hover, select, shortcuts), remoção de `BrowserAgent` morto e verificação real de mutações pós-ação.
- `ai-control-mode`: Remoção do driver `robotjs` para interações web, consolidando todo o input simulado em primitivas CDP auditadas e seguras.
- `tab-management`: Notificação de troca de aba diretamente ao `BrowserManager` para sincronização imediata de contexto do agente.
- `test-coverage`: Introdução de testes de integração end-to-end com Chromium real rodando contra servidor local de teste.

## Impact

- **Código Afetado**:
  - `src/core/browser_manager.ts`: Gerenciamento multi-target e waiters (NetworkIdle, Mutation).
  - `src/agents/action_agent.ts`: Novos comandos, remoção de referências a `robotjs` e fallback desnecessário.
  - `src/agents/browser_agent.ts`: Decomissionado e removido do build.
  - `src/ai/ai_control_mode.ts`: Limpeza de dependência nativa `robotjs`.
  - `src/ai/visual_perception.ts`: Suporte recursivo a Shadow DOM e iframes, layout bounds estáveis.
  - `src/ai/assistant_response.ts`: Verificação inteligente via DOM diff / mutations, novo vocabulário.
  - `src/main.ts` e `src/main/tabs.ts`: Chaveamento de CDP no `switchToTab`, remoção de `--disable-web-security`.
  - `src/preload.ts` e `src/ui/App.tsx`: Unificação do chat sobre IPC (eliminando WebSocket local).
- **Dependências**:
  - Remoção ou desacoplamento da dependência nativa `robotjs` do ciclo principal de navegação.
- **Segurança**:
  - Reativação completa do modelo de segurança e isolamento de processos do Chromium.
