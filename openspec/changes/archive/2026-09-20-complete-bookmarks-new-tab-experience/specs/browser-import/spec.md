## ADDED Requirements

### Requirement: Importação integrada ao store de favoritos
Toda importação de favoritos SHALL gravar no store versionado de favoritos por uma operação única, aplicar a mesma regra de equivalência entre URLs e devolver um relatório com itens adicionados, ignorados e inválidos.

#### Scenario: Importação bem-sucedida com itens mistos
- **WHEN** um perfil importado contém favoritos novos, duplicados e inválidos
- **THEN** somente itens novos válidos são persistidos e o relatório informa as contagens de cada categoria

#### Scenario: Falha antes da confirmação
- **WHEN** a leitura ou validação da origem falha antes de a importação ser confirmada
- **THEN** o store de favoritos permanece inalterado e o erro é apresentado ao usuário

#### Scenario: Pastas importadas
- **WHEN** a origem fornece uma hierarquia de pastas suportada
- **THEN** a hierarquia e a ordem dos itens são preservadas no store de favoritos

### Requirement: Resultado de importação observável
O navegador SHALL apresentar o resultado final da importação e SHALL atualizar todas as superfícies de favoritos após a persistência, sem exigir reinicialização.

#### Scenario: Atualização após importação
- **WHEN** a importação conclui com pelo menos um favorito novo
- **THEN** barra, gerenciador e estado da estrela passam a consultar a coleção atualizada

#### Scenario: Nenhum item novo
- **WHEN** todos os itens da origem são duplicados ou inválidos
- **THEN** o navegador informa que nenhum favorito foi adicionado sem tratar o resultado como falha de persistência
