## ADDED Requirements

### Requirement: Navegação e sugestões respeitam o contexto solicitante

Comandos de navegação e resultados de sugestões SHALL operar na aba da janela autorizada e pesquisar somente abas/histórico do seu perfil, separando contexto comum de privado.

#### Scenario: Aba global diferente da janela solicitante
- **WHEN** a janela A usa Voltar com a última aba global pertencendo à janela B
- **THEN** apenas a aba ativa autorizada da janela A navega

#### Scenario: Sugestões de abas abertas
- **WHEN** a janela A pesquisa texto presente só no título de aba de B ou numa aba privada alheia
- **THEN** a resposta de A não contém esse título ou URL
