## Context

O harness atual do Oyvyo conecta ao primeiro target do Chromium no boot e permanece estático, ignorando a criação ou chaveamento de abas. A camada de percepção (Set-of-Marks) e a execução de ações (CDP vs robotjs) foram construídas com suposições de página única estática, resultando em falhas graves de sincronização em SPAs, verificações vazias de sucesso e brechas de segurança. Ver detalhes de motivação em [proposal.md](proposal.md).

## Goals / Non-Goals

**Goals:**
- Prover um harness de controle CDP dinâmico que rastreia e comuta instantaneamente para a aba ativa (`BrowserView`).
- Eliminar completamente o uso de `robotjs` e coordenadas de tela na web, padronizando em eventos CDP de alta fidelidade baseados em viewport.
- Implementar sincronização determinística (Network Idle + DOM Mutation + Layout Stability) para eliminar race conditions e `setTimeout` empíricos.
- Expandir a percepção visual para Shadow DOM e Iframes com proteção contra sobreposição de tags numéricas.
- Transformar a verificação de ações em um processo real baseado em mutações do DOM e mudanças de estado de nós.
- Restaurar a segurança nativa do Chromium (remover `--disable-web-security`) e unificar a comunicação interna da UI em Electron IPC isolado.
- Adicionar testes de integração reais rodando contra instâncias reais de Chromium e fixtures locais.

**Non-Goals:**
- Não iremos construir um framework genérico de automação de desktop fora do navegador (o foco é 100% o harness do navegador web).
- Não suportaremos automação de closed Shadow Roots inacessíveis via DOM JavaScript sem auxílio de OCR puramente visual.
- Não manteremos retrocompatibilidade com o comando selector-based legado do `BrowserAgent`.

## Decisions

### 1. Multiplexação Dinâmica de Sessões CDP por Aba
- **Decisão:** O `BrowserManager` não manterá apenas um cliente CDP fixo. Ele manterá uma referência ao `activeTabId` e associará a sessão CDP ao `webContents.debugger` ou ao `targetId` específico da aba ativa. Ao invocar `switchToTab(tabId)`, o `BrowserManager` executa o retargeting de forma atômica antes de despachar eventos para o agente.
- **Alternativa Considerada:** Reiniciar todo o processo do Electron ou criar instâncias separadas de `BrowserManager` por aba. Rejeitada pelo alto consumo de memória e latência de reconexão de sockets.

### 2. Aposentadoria Definitiva do `robotjs` e Eliminação do `BrowserAgent`
- **Decisão:** Remover o uso de `robotjs` para o fluxo de navegação web. O protocolo CDP (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`) lida nativamente com coordenadas CSS de viewport, respeita `devicePixelRatio` sem cálculos manuais e não invade o desktop do usuário. A classe órfã `BrowserAgent` será deletada e suas primitivas (`goto`, `scroll`, `clickId`, `type`) serão integradas estritamente no vocabulário do `ActionAgent`.
- **Alternativa Considerada:** Tentar calcular o offset de tela somando posição da janela + bounds da barra de ferramentas + escala Retina. Rejeitada por extrema fragilidade com múltiplos monitores, redimensionamento de janela e riscos de segurança.

### 3. Sincronização em Três Estágios (Network + DOM + RAF)
- **Decisão:** O `waitForDomReady` será substituído por um pipeline de três estágios:
  1. *Network Idle*: Aguardar 0 requisições HTTP ativas por 500ms (com teto máximo de 4s para conexões persistentes).
  2. *Mutation Silence*: Aguardar ausência de mutações na árvore DOM (via `MutationObserver`) por 200ms.
  3. *Layout Stability*: Aguardar dois `requestAnimationFrame` consecutivos sem deslocamento de bounding box.
- **Alternativa Considerada:** Usar apenas `setTimeout(..., 500)`. Rejeitada porque páginas pesadas falham por lentidão e páginas leves sofrem latência artificial acumulada.

### 4. Percepção SoM Recursiva (Deep DOM + Frame Mapping)
- **Decisão:** O script injetado de Set-of-Marks utilizará um crawler recursivo que:
  - Percorre `element.shadowRoot` para colecionar elementos dentro de Web Components.
  - Para `<iframe>` do mesmo domínio ou via CDP `Page.getFrameTree`, inspeciona o documento interno e projeta as coordenadas relativas do frame somando o offset do elemento `<iframe>` no viewport pai.
  - Aplica um algoritmo de dispersão (nudge anti-colisão) para afastar tags numéricas muito próximas.
- **Alternativa Considerada:** Tirar print cru e pedir ao VLM para predizer coordenadas numéricas (x, y) de 0 a 1000. Rejeitada porque modelos pequenos (Gemma/Qwen) têm péssima precisão de coordenadas em resoluções altas sem grounding prévio.

### 5. Verificação Pós-Ação com Snapshot de Mutação
- **Decisão:** Antes de disparar qualquer ação (ex.: `clickId`), o harness registra um snapshot leve de estado (hash de nós visíveis, contagem de elementos e atributos `aria-*` do alvo). Após a ação e a sincronização, o `verifyCommand` compara se houve mutação de nós, surgimento de modais ou mudança de estado. Cliques que não causarem nenhuma alteração no DOM nem na URL serão marcados como `failed` com detalhe explicativo para que o LLM tente outra abordagem.
- **Alternativa Considerada:** Usar uma chamada extra de VLM após cada clique para "olhar" se o botão funcionou. Rejeitada pelo alto custo de tokens e latência excessiva (3-5s a cada clique).

### 6. Segurança e Unificação de Transporte (IPC Puro)
- **Decisão:**
  - Deletar a flag `--disable-web-security` de `src/main.ts`.
  - Migrar a comunicação da interface React com o agente de WebSocket (porta 9424) para IPC nativo do Electron (`ipcRenderer.invoke` / `webContents.send`).
  - O suporte a `OYVYO_REMOTE_WS` será mantido estritamente como cliente remoto quando o usuário configurar explicitamente um servidor externo, sem abrir servidor local desnecessário no desktop do usuário.
- **Alternativa Considerada:** Manter o WebSocket local rodando em porta aleatória com token de autenticação. Rejeitada por adicionar complexidade desnecessária em relação ao IPC nativo do Electron que já é isolado por design.

### 7. Test Harness de Integração Real
- **Decisão:** Configurar um script de teste E2E com Vitest que sobe um servidor HTTP estático local na porta de teste com fixtures (botões, iframes, componentes dinâmicos) e executa o `BrowserManager` e `ActionAgent` contra um processo headless real do Chromium.
- **Alternativa Considerada:** Manter apenas os 93 testes unitários com `vi.mock('chrome-remote-interface')`. Rejeitada porque mocks sintéticos escondem erros de tempo de execução do CDP e do DOM real.

## Risks / Trade-offs

- **[Risco]** Remoção de `--disable-web-security` pode impedir acesso a iframes cross-origin via JavaScript injetado direto no top frame.
  → **Mitigação:** Utilizar o protocolo CDP com `Target.setAutoAttach` e `Page.captureScreenshot` por frame, que possui privilégios de navegador e não viola a política de mesma origem do usuário.
- **[Risco]** A sincronização de Network Idle pode demorar em sites com analíticos contínuos ou streams de áudio/vídeo.
  → **Mitigação:** Estabelecer um timeout rígido de 3 segundos para Network Idle, ignorando requisições com header `Accept: text/event-stream` ou tipos de mídia contínuos.
- **[Risco]** Remoção de `robotjs` impede emulação de cliques fora da janela do Electron.
  → **Mitigação:** O objetivo do Oyvyo é ser um navegador com agente web integrado, não um controlador de desktop OS (como PyAutoGUI). A remoção reduz superfícies de ataque e falhas de compilação de binários nativos no macOS/Linux/Windows.

## Migration Plan

1. **Fase 1**: Refatoração do `BrowserManager` (suporte a abas dinâmicas, ciclo de vida e waiters).
2. **Fase 2**: Remodelação do `VisualPerceptionLayer` (Shadow DOM, iframes e anti-colisão).
3. **Fase 3**: Hardening do `ActionAgent` (remoção do `BrowserAgent`, vocabulário expandido e verificação de mutação).
4. **Fase 4**: Limpeza de segurança no `main.ts` (remover switches inseguros, migrar WebSocket para IPC).
5. **Fase 5**: Criação do harness de testes de integração com Chromium real e validação.
