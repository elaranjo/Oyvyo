## ADDED Requirements

### Requirement: Histórico persiste até o limite de retenção sem perda silenciosa

O histórico SHALL gravar registros confirmados dentro da política de retenção; limite físico de armazenamento ou falha na fonte principal MUST resultar em compactação/migração controlada ou erro recuperável, nunca em confirmação falsa seguida de restauração de versão antiga.

#### Scenario: Retenção configurada alcançada
- **WHEN** o número de visitas se aproxima do limite configurado
- **THEN** registros novos continuam consultáveis após reinício e antigos são descartados apenas conforme a política explícita

#### Scenario: Fallback mais recente
- **WHEN** falha de escrita salva versão posterior numa fonte alternativa
- **THEN** a inicialização seguinte recupera a versão íntegra mais recente e reconciliará a fonte principal antes de confirmar persistência
