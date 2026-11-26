## Purpose

Controlar ações do agente por risco e intenção antes da execução.

## Requirements

### Requirement: Classificação de comandos
Cada comando SHALL ser classificado como leitura, reversível, mutável ou sensível.

#### Scenario: Comando classificado
- **WHEN** um comando chega à política
- **THEN** recebe exatamente uma categoria de risco antes da execução

### Requirement: Política de autorização
O sistema SHALL avaliar regras na ordem deny → allow → ask; comandos negados nunca são executados.

#### Scenario: Comando negado
- **WHEN** uma regra deny corresponde ao comando
- **THEN** o comando é rejeitado e não chega ao executor

### Requirement: Decisão do usuário e expiração
Solicitações SHALL identificar ação, alvo e risco; rejeição, expiração e cancelamento impedem a execução automática.

#### Scenario: Confirmação expirada
- **WHEN** uma confirmação expira, é rejeitada ou cancelada
- **THEN** a ação não é executada automaticamente
