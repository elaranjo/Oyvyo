## Purpose

Quebra o blob `main.ts`, remove IPC órfão, torna o transporte de chat/settings consistente e corrige declarações de tipo incorretas.

## Requirements

### Requirement: main.ts modularizado
O processo principal SHALL ser dividido em módulos coesos (settings/keys, tabs, pipeline de chat, IPC), em vez de um único arquivo de ~1790 linhas.

#### Scenario: Módulos extraídos
- **WHEN** o processo principal é inspecionado
- **THEN** cada responsabilidade (settings, tabs, chat, IPC) vive em um módulo dedicado

### Requirement: Sem IPC órfão
Canais IPC expostos no preload mas nunca usados pela UI SHALL ser removidos ou explicitamente conectados.

#### Scenario: Superfície IPC limpa
- **WHEN** a superfície do preload é auditada
- **THEN** cada método exposto tem um caller real na UI ou é removido

### Requirement: Transporte de chat/settings consistente
O transporte interno de chat e settings SHALL usar os canais IPC permitidos e validados da ponte do navegador, sem servidor WebSocket de automação ou canais enviados mas nunca ouvidos. A consistência SHALL preservar os limites de remetente, payload e ciclo de vida definidos para o processo principal.

#### Scenario: Canais sem listener removidos
- **WHEN** `update-plan`/`chat-response` são enviados pelo main
- **THEN** ou têm listener no renderer, ou são removidos em favor do transporte único

### Requirement: Declarações de tipo corretas
`global.d.ts` SHALL declarar apenas o que o preload realmente expõe.

#### Scenario: Tipos alinhados ao preload
- **WHEN** `global.d.ts` é comparado ao preload
- **THEN** não declara `window.electron` (que o preload não expõe) e reflete a superfície real
