## Purpose

Garante que a `TabBar` da UI seja populada com o estado real de tabs do main process, em vez de renderizar vazia porque `tabs`/`activeTabId` nunca são conectados.

## Requirements

### Requirement: TabBar populada com tabs reais
A `TabBar` SHALL exibir as tabs reais gerenciadas pelo main process, refletindo criação, seleção e fechamento, sem perder tabs existentes durante essas operações.

#### Scenario: Tabs carregadas na inicialização
- **WHEN** a UI monta e há tabs ativas no main process
- **THEN** a `TabBar` exibe essas tabs com a tab ativa destacada

#### Scenario: Nova tab refletida
- **WHEN** uma nova tab é criada pela UI ou por um link que abre nova janela
- **THEN** a `TabBar` adiciona a nova tab, mantém as tabs anteriores e destaca a nova tab como ativa

#### Scenario: Tab fechada refletida
- **WHEN** uma tab é fechada
- **THEN** a `TabBar` remove somente essa tab e atualiza a seleção ativa para uma tab existente quando aplicável

### Requirement: Ações de tab funcionais na UI
`createTab`/`switchTab`/`closeTab` SHALL ter efeito real quando acionados pela UI, e SHALL reportar falha quando o alvo ou a janela não estiver disponível.

#### Scenario: Nova tab criada pelo botão
- **WHEN** o usuário clica no botão de nova tab
- **THEN** uma nova tab é criada, registrada, exibida na `TabBar` e selecionada

#### Scenario: Troca de tab pela UI
- **WHEN** o usuário clica numa tab existente na `TabBar`
- **THEN** o main process exibe essa tab sem destruir ou remover as demais, e a UI reflete a nova seleção

#### Scenario: Fechamento de tab pela UI
- **WHEN** o usuário clica no botão de fechar de uma tab
- **THEN** essa tab é descartada, deixa de ser exibida e outra tab válida é selecionada se ainda houver tabs

#### Scenario: Operação com alvo inválido
- **WHEN** uma operação de criação, troca ou fechamento não consegue resolver uma janela ou tab válida
- **THEN** o IPC retorna `success: false` e o estado das tabs permanece consistente

### Requirement: Sincronização imediata de estado com o BrowserManager
O módulo de tabs (`src/main/tabs.ts`) SHALL notificar explicitamente o `BrowserManager` sempre que uma aba for criada, selecionada ou fechada, fornecendo o identificador e webContents correspondentes.

#### Scenario: Notificação na troca de aba
- **WHEN** a função `switchToTab(tabId)` é invocada
- **THEN** o `BrowserManager` recebe o evento de troca e atualiza seu target CDP antes de concluir a transição da interface

### Requirement: URL input reflects the active page
The browser URL input SHALL display the committed URL of the currently active page whenever the active tab's navigation state changes.

#### Scenario: Main-frame navigation updates the URL input
- **WHEN** the active page completes a main-frame navigation, including a redirect
- **THEN** the URL input displays the final page URL

#### Scenario: In-page navigation updates the URL input
- **WHEN** the active page changes its URL through in-page navigation such as a hash or history API update
- **THEN** the URL input displays the new page URL

#### Scenario: Switching tabs updates the URL input
- **WHEN** the user selects a different tab
- **THEN** the URL input displays the selected tab's current URL

#### Scenario: History navigation updates the URL input
- **WHEN** the user navigates backward or forward in the active tab's history
- **THEN** the URL input displays the resulting page URL after navigation completes

#### Scenario: User editing is not overwritten before navigation
- **WHEN** the user is typing or editing a URL before submitting navigation and no page navigation state has changed
- **THEN** the URL input retains the user's in-progress text

### Requirement: Links que abrem nova tab preservam a navegação
Quando uma página solicita uma nova janela ou tab, o navegador SHALL criar uma tab independente, selecioná-la e preservar a capacidade de retornar e alternar para todas as tabs anteriores.

#### Scenario: Link com target blank
- **WHEN** o usuário ativa um link que solicita uma nova janela
- **THEN** uma nova tab é criada com a URL solicitada e exibida como a tab ativa

#### Scenario: Alternância após abertura por link
- **WHEN** uma nova tab foi aberta por link e o usuário seleciona uma tab anterior
- **THEN** a tab anterior volta a ser exibida e a nova tab permanece disponível na `TabBar`

#### Scenario: Navegação independente entre tabs
- **WHEN** o usuário alterna entre tabs com páginas diferentes
- **THEN** cada tab exibe seu próprio `BrowserView` e mantém seu histórico/URL independentemente das demais

### Requirement: Indicador visual de carregamento de abas e páginas
O gerenciador de abas e a interface do navegador SHALL monitorar os eventos de início, término e falha de carregamento de cada aba e fornecer retorno visual imediato na aba ativa e nos controles de navegação.

#### Scenario: Início de carregamento exibe estado ativo
- **WHEN** a página de uma aba inicia carregamento (`did-start-loading`)
- **THEN** a aba exibe um indicador visual de carregamento e o botão de recarregar pode ser alternado ou exibir animação indicando atividade

#### Scenario: Fim de carregamento restaura estado normal
- **WHEN** o carregamento da aba finaliza (`did-stop-loading` ou `did-fail-load`)
- **THEN** o indicador visual de carregamento é desativado e o botão de recarregar volta ao estado estático padrão
