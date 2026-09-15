## ADDED Requirements

### Requirement: Sincronização imediata de estado com o BrowserManager
O módulo de tabs (`src/main/tabs.ts`) SHALL notificar explicitamente o `BrowserManager` sempre que uma aba for criada, selecionada ou fechada, fornecendo o identificador e webContents correspondentes.

#### Scenario: Notificação na troca de aba
- **WHEN** a função `switchToTab(tabId)` é invocada
- **THEN** o `BrowserManager` recebe o evento de troca e atualiza seu target CDP antes de concluir a transição da interface
