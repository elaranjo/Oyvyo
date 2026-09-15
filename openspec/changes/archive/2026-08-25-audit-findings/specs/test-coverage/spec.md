## Purpose

Garante cobertura de testes para as camadas centrais do projeto que hoje não têm nenhum teste, reduzindo o risco de regressão.

## ADDED Requirements

### Requirement: Testes para camadas centrais
As camadas centrais sem cobertura SHALL ter testes: `ActionAgent`, `ActionQueue`, `BrowserManager`, `VisualPerceptionLayer`, `HumanInteraction`, `LocalModels`, `EmbeddedModels`, model clients, `AIControl`, `browserImporter`, `preload`, `main.ts` (IPC/chat), UI React e i18n.

#### Scenario: Cobertura de ActionAgent
- **WHEN** `ActionAgent` é exercitado
- **THEN** seus comandos e roteamento por modo são testados

#### Scenario: Cobertura de BrowserManager
- **WHEN** `BrowserManager` é exercitado
- **THEN** conexão, retry e `evaluate` são testados

#### Scenario: Cobertura de main.ts
- **WHEN** o pipeline de chat e os handlers IPC são exercitados
- **THEN** o fluxo ponta a ponta é testado

### Requirement: Testes executáveis
Os testes SHALL rodar via `npm run test` sem falhas e sem testes skipados.

#### Scenario: Suíte verde
- **WHEN** `npm run test` é executado
- **THEN** todos os testes passam e nenhum está `.skip`/`.only`
