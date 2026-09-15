## ADDED Requirements

### Requirement: Conexão CDP dinamicamente vinculada à aba ativa
O `BrowserManager` SHALL manter a sessão de controle do CDP estritamente vinculada ao `targetId` ou `BrowserView` correspondente à aba ativa atual do navegador.

#### Scenario: Chaveamento para aba ativa
- **WHEN** o usuário ou o sistema seleciona uma aba diferente via `switchToTab(tabId)`
- **THEN** o `BrowserManager` desconecta do target anterior e anexa a sessão CDP ao target da aba recém-selecionada antes de qualquer execução de comando ou percepção

### Requirement: Retargeting automático em ciclo de vida de abas
O `BrowserManager` SHALL escutar eventos do CDP (`Target.targetCreated`, `Target.targetDestroyed`) e fechamento de abas para manter a integridade da conexão sem deixar ponteiros mortos.

#### Scenario: Fechamento da aba ativa
- **WHEN** a aba atualmente controlada pelo CDP é fechada
- **THEN** o `BrowserManager` desacopla a sessão com segurança e aguarda o chaveamento para a próxima aba ativa
