## ADDED Requirements

### Requirement: Estado de abas serializável
O estado público de abas SHALL fornecer uma representação versionável por `ProfileContext` de cada janela, ordem de abas, aba ativa e destinos restauráveis, sem incluir objetos de runtime, conteúdo de páginas, credenciais ou abas de outro perfil.

#### Scenario: Snapshot solicitado
- **WHEN** o sistema de sessão solicita o estado atual
- **THEN** recebe uma representação consistente das janelas e abas na ordem apresentada ao usuário

#### Scenario: URL contém credenciais
- **WHEN** uma aba navega para URL com informação de usuário embutida
- **THEN** a representação persistível remove as credenciais antes de ser entregue ao armazenamento

#### Scenario: Snapshot de um perfil
- **WHEN** o serviço solicita estado para um `ProfileContext`
- **THEN** a representação contém somente janelas e abas pertencentes àquele perfil

### Requirement: Restauração coordenada de abas
O gerenciador de abas SHALL recriar o estado válido de uma sessão preservando ordem e seleção, e SHALL publicar estados intermediários consistentes durante a restauração.

#### Scenario: Restaurar múltiplas abas
- **WHEN** uma janela é recriada a partir de snapshot válido
- **THEN** suas abas aparecem na ordem salva e a aba ativa salva é selecionada quando válida

#### Scenario: Destino não restaurável
- **WHEN** uma aba salva possui destino inválido ou proibido
- **THEN** essa aba é substituída por destino seguro ou omitida sem impedir a restauração das demais

### Requirement: Reabertura persistente de abas fechadas
O fechamento de uma aba comum SHALL produzir uma entrada sanitizada para reabertura, e reabrir SHALL restaurar o destino em uma nova aba funcional sem ressuscitar contexto privado.

#### Scenario: Aba comum fechada
- **WHEN** o usuário fecha uma aba HTTP ou HTTPS fora de modo privado
- **THEN** uma entrada sanitizada é adicionada à lista de fechadas recentemente

#### Scenario: Aba privada fechada
- **WHEN** o usuário fecha uma aba pertencente a contexto privado
- **THEN** nenhuma entrada persistente é criada
