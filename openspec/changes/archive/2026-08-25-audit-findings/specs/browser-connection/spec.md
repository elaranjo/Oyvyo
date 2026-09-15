## Purpose

Garante que a falha de conexão CDP seja visível ao usuário, em vez de degradar silenciosamente para um client no-op que faz a camada de agente/percepção rodar sem efeito.

## ADDED Requirements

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
