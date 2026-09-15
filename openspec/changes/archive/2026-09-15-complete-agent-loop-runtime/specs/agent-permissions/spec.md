## Purpose

Controlar ações do agente por risco e intenção, garantindo que ações mutáveis ou sensíveis sejam negadas, permitidas por política ou confirmadas pelo usuário antes da execução.

## ADDED Requirements

### Requirement: Classificação de comandos
Cada comando SHALL ser classificado como leitura, ação reversível, ação mutável ou ação sensível, considerando tipo, destino, dados e contexto da sessão.

#### Scenario: Leitura independente
- **WHEN** o agente solicita uma observação ou consulta sem efeito externo
- **THEN** o comando é classificado como leitura e não exige confirmação individual

#### Scenario: Ação mutável
- **WHEN** o agente tenta digitar, submeter, navegar para um destino ou alterar o modo de controle
- **THEN** o comando recebe uma classificação de risco antes de ser executado

### Requirement: Política de autorização
O sistema SHALL avaliar regras de negação antes de regras de permissão; comandos negados SHALL nunca ser executados, comandos permitidos SHALL prosseguir e comandos sem decisão SHALL aguardar confirmação do usuário.

#### Scenario: Regra de negação vence
- **WHEN** um comando corresponde simultaneamente a uma regra de permissão e a uma regra de negação
- **THEN** o sistema nega o comando e registra o motivo sem chamar o executor

#### Scenario: Confirmação necessária
- **WHEN** um comando não corresponde a nenhuma regra aplicável e possui efeito externo ou mutável
- **THEN** o sistema pausa o loop, solicita confirmação com contexto suficiente e somente executa após aprovação explícita

### Requirement: Decisão do usuário e expiração
Uma solicitação de confirmação SHALL identificar a ação, o alvo, o risco e os comandos afetados; rejeição, expiração ou cancelamento SHALL produzir resultado explícito e impedir a continuação automática daquela ação.

#### Scenario: Usuário rejeita
- **WHEN** o usuário rejeita uma solicitação de permissão
- **THEN** o comando é marcado como `denied`, nenhum efeito é produzido e o modelo recebe o resultado para ajustar ou encerrar

#### Scenario: Solicitação expira
- **WHEN** o usuário não responde dentro do timeout configurado
- **THEN** a solicitação expira, o comando não é executado e a interação termina ou continua somente conforme política definida
