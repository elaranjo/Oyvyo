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
