## ADDED Requirements

### Requirement: Consulta de histórico é paginada e não bloqueia interação

Consultas de histórico SHALL retornar páginas limitadas, resultados determinísticos e cancelamento/invalidade de consultas obsoletas; a retenção máxima configurada MUST permanecer persistível sem impedir navegação ou interação da UI.

#### Scenario: Consulta com retenção completa
- **WHEN** a pessoa pesquisa no histórico após atingir o limite configurado de visitas
- **THEN** recebe a primeira página ordenada sem varrer e transferir todos os registros para a UI

#### Scenario: Busca é substituída
- **WHEN** uma segunda consulta é emitida antes da primeira terminar
- **THEN** a resposta antiga não substitui a nova nem bloqueia a aba ativa
