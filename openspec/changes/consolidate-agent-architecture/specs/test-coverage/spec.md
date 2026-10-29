## ADDED Requirements

### Requirement: Evidência sintética identificada
Testes com modelo ou executor simulados SHALL ser identificados como sintéticos e SHALL NOT sustentar alegação de latência de inferência ou desempenho fim a fim de navegador/modelo real.

#### Scenario: Ranking e gating simulados
- **WHEN** um teste usa respostas de modelo e execução simuladas
- **THEN** ele verifica o comportamento esperado e identifica seus limites, sem apresentar o tempo do mock como desempenho real

### Requirement: Cobertura preservada na consolidação
A remoção de orquestração antiga SHALL preservar os testes comportamentais dos helpers ainda utilizados e a cobertura de autorização, cancelamento, efeito e conclusão do runtime ativo. Testes exclusivos de componentes removidos SHALL ser aposentados junto a esses componentes.

#### Scenario: Extração do executor
- **WHEN** o executor é movido para um módulo dedicado
- **THEN** os testes de comandos, falhas, cancelamento e evidência continuam exercitando o executor consumido pelo runtime ativo

## MODIFIED Requirements

### Requirement: Testes para camadas centrais
As camadas centrais sem cobertura SHALL ter testes: `ActionAgent`, `ActionQueue`, `BrowserManager`, `VisualPerceptionLayer`, `HumanInteraction`, `EmbeddedModels`, executor de comandos e contratos compartilhados, adaptadores de modelo/runtime Rust, `AIControl`, `browserImporter`, `preload`, `main.ts` (IPC/chat), UI React e i18n.

#### Scenario: Cobertura de ActionAgent
- **WHEN** `ActionAgent` é exercitado
- **THEN** seus comandos e roteamento por modo são testados

#### Scenario: Cobertura de BrowserManager
- **WHEN** `BrowserManager` é exercitado
- **THEN** conexão, retry e `evaluate` são testados

#### Scenario: Cobertura de main.ts
- **WHEN** o pipeline de chat e os handlers IPC são exercitados
- **THEN** o fluxo ponta a ponta é testado
