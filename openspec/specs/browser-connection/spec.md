## Purpose

Garante que a falha de conexão CDP seja visível ao usuário, em vez de degradar silenciosamente para um client no-op que faz a camada de agente/percepção rodar sem efeito.

## Requirements

### Requirement: Falha de conexão CDP visível
Quando o CDP não conecta, o sistema SHALL reportar um erro claro ao usuário, em vez de usar `createClientStub()` que executa no-ops silenciosos.

#### Scenario: CDP indisponível
- **WHEN** o app inicia sem um target CDP acessível
- **THEN** o usuário vê um estado de erro explícito indicando que o browser/agente não está conectado

#### Scenario: Ação executada sem CDP
- **WHEN** o usuário envia um comando de chat ou ação sem conexão CDP
- **THEN** o sistema retorna um erro visível, não um sucesso falso

### Requirement: Estado de conexão exposto
O estado de conexão CDP SHALL ser exposto à UI para que o usuário saiba se o agente está operacional.

#### Scenario: Indicador de conexão
- **WHEN** a conexão CDP muda de estado
- **THEN** a UI reflete o estado (conectado/desconectado) de forma visível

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
