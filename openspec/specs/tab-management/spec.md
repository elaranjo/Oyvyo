## Purpose

Garante que a `TabBar` da UI seja populada com o estado real de tabs do main process, em vez de renderizar vazia porque `tabs`/`activeTabId` nunca são conectados.

## Requirements

### Requirement: TabBar populada com tabs reais
A `TabBar` SHALL exibir as tabs reais gerenciadas pelo main process, refletindo criação, seleção e fechamento.

#### Scenario: Tabs carregadas na inicialização
- **WHEN** a UI monta e há tabs ativas no main process
- **THEN** a `TabBar` exibe essas tabs com a tab ativa destacada

#### Scenario: Nova tab refletida
- **WHEN** uma nova tab é criada
- **THEN** a `TabBar` atualiza para exibir a nova tab

#### Scenario: Tab fechada refletida
- **WHEN** uma tab é fechada
- **THEN** a `TabBar` remove a tab e atualiza a seleção ativa

### Requirement: Ações de tab funcionais na UI
`createTab`/`switchTab`/`closeTab` SHALL ter efeito real quando acionados pela UI.

#### Scenario: Troca de tab pela UI
- **WHEN** o usuário clica numa tab na `TabBar`
- **THEN** o main process troca para essa tab e a UI reflete a mudança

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
