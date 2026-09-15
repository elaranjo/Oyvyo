## MODIFIED Requirements

### Requirement: Estratégia de clique única
O sistema SHALL usar Set-of-Marks via `clickId` para targeting; IDs SHALL ser renovados após mudanças de página e somente IDs associados ao viewport atual poderão ser executados.

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação de clique é executada
- **THEN** usa a estratégia canônica definida, sem ambiguidade entre `clickId` e selectors

#### Scenario: ID visual renovado
- **WHEN** a submissão da busca muda o conteúdo da página
- **THEN** a próxima ação de clique usa um ID da nova marcação

#### Scenario: ID visual obsoleto
- **WHEN** o ID foi produzido antes de uma navegação, scroll ou nova marcação
- **THEN** o comando é rejeitado como obsoleto e o runtime solicita nova observação

#### Scenario: ID obsoleto
- **WHEN** um clique referencia um ID anterior à nova observação
- **THEN** o comando é rejeitado e uma nova observação é solicitada

### Requirement: Execução autorizada e observável
Toda ação SHALL passar pela autorização e retornar resultado e evidência verificável; falha de verificação SHALL impedir que o passo seja considerado concluído.

#### Scenario: Leituras independentes em paralelo
- **WHEN** uma rodada contém somente leituras independentes e o limite de concorrência permite
- **THEN** elas podem iniciar em paralelo e seus resultados são associados aos comandos corretos

#### Scenario: Escritas em série
- **WHEN** uma rodada contém comandos mutáveis ou comandos cuja ordem altera o resultado
- **THEN** são executados em série, respeitando autorização e dependências

#### Scenario: Alvo incompatível
- **WHEN** o modelo escolhe um elemento não editável para digitação ou uma referência inválida para clique
- **THEN** o executor rejeita o comando com a evidência do elemento e não escolhe outro alvo automaticamente

#### Scenario: Falha não mascarada
- **WHEN** o executor falha ou a verificação não confirma o critério
- **THEN** o resultado é `failed` ou `inconclusive` e a interação não retorna sucesso global sem uma decisão posterior válida

#### Scenario: Submissão confirmada
- **WHEN** a submissão produz alteração de URL ou DOM compatível com o critério
- **THEN** o resultado inclui evidência e permite avançar o plano

#### Scenario: Evidência insuficiente
- **WHEN** não há alteração observável após uma ação
- **THEN** o resultado é `failed` ou `inconclusive` e o passo permanece pendente
