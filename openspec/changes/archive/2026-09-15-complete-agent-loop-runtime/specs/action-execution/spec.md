## MODIFIED Requirements

### Requirement: Estratégia de clique única
O sistema SHALL ter uma única estratégia canônica de targeting de elementos: Set-of-Marks via `clickId`; coordenadas somente poderão ser usadas quando produzidas por uma observação visual válida, e selectors não poderão ser usados como fallback implícito.

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação de clique é executada
- **THEN** usa um ID visual válido associado ao viewport atual e rejeita selector ou coordenadas inventadas

#### Scenario: ID visual obsoleto
- **WHEN** o ID foi produzido antes de uma navegação, scroll ou nova marcação
- **THEN** o comando é rejeitado como obsoleto e o runtime solicita nova observação

### Requirement: Comando checkCDP funcional
O comando `checkCDP` SHALL ter execução real que reporte o estado da conexão, em vez de ser declarado mas sem branch de execução.

#### Scenario: checkCDP executado
- **WHEN** o comando `checkCDP` é emitido
- **THEN** retorna o estado real da conexão CDP sem alterar a página

### Requirement: Código morto removido
Funções sem callers (`LocalModels.planActions`, `VisualPerceptionLayer.findMatchingElements`, `HumanInteraction.pasteText`, `AIControl.typeKey`) SHALL ser removidas ou explicitamente conectadas.

#### Scenario: Código morto eliminado
- **WHEN** o código é auditado
- **THEN** nenhuma função pública sem callers permanece no código de produção

### Requirement: Execução autorizada e observável
Toda ação SHALL passar pela política de autorização antes do executor; comandos de leitura independentes PODERÃO executar em paralelo até o limite configurado, enquanto comandos mutáveis, sensíveis ou dependentes SHALL executar em série. Cada execução SHALL retornar resultado e evidência verificável.

#### Scenario: Leituras independentes em paralelo
- **WHEN** uma rodada contém somente leituras independentes e o limite de concorrência permite
- **THEN** elas podem iniciar em paralelo e seus resultados são associados aos comandos corretos

#### Scenario: Escritas em série
- **WHEN** uma rodada contém comandos mutáveis ou comandos cuja ordem altera o resultado
- **THEN** são executados em série, respeitando autorização e dependências

#### Scenario: Falha não mascarada
- **WHEN** o executor falha ou a verificação não confirma o critério
- **THEN** o resultado é `failed` ou `inconclusive` e a interação não retorna sucesso global sem uma decisão posterior válida
