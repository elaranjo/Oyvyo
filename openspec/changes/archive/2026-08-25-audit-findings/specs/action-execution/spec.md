## Purpose

Consolida as duas estratégias de clique (ActionAgent vs BrowserAgent), remove código morto e garante que o comando `checkCDP` tenha execução real.

## ADDED Requirements

### Requirement: Estratégia de clique única
O sistema SHALL ter uma única estratégia canônica de targeting de elementos (Set-of-Marks via `clickId` ou selectors), sem duas camadas conflitantes.

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação de clique é executada
- **THEN** usa a estratégia canônica definida, sem ambiguidade entre `clickId` e selectors

### Requirement: Comando checkCDP funcional
O comando `checkCDP` SHALL ter execução real que reporta o estado da conexão, em vez de ser declarado mas sem branch de execução.

#### Scenario: checkCDP executado
- **WHEN** o comando `checkCDP` é emitido
- **THEN** retorna o estado real da conexão CDP

### Requirement: Código morto removido
Funções sem callers (`LocalModels.planActions`, `VisualPerceptionLayer.findMatchingElements`, `HumanInteraction.pasteText`, `AIControl.typeKey`) SHALL ser removidas ou explicitamente conectadas.

#### Scenario: Código morto eliminado
- **WHEN** o código é auditado
- **THEN** nenhuma função pública sem callers permanece no código de produção
