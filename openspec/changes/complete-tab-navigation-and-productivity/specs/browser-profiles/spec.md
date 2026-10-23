## ADDED Requirements

### Requirement: Ownership de abas é derivado da janela e do perfil

Cada aba SHALL ser associada pelo processo principal à janela e ao `ProfileContext` obtidos do runtime confiável, e o renderer MUST NOT escolher ou sobrescrever essa associação.

#### Scenario: Criar aba em perfil atual
- **WHEN** uma janela cria uma aba sem fornecer identidade de perfil
- **THEN** a aba herda o contexto confiável da janela e usa a partição correspondente

#### Scenario: Remetente divergente
- **WHEN** um renderer envia comando para aba que não pertence ao contexto do remetente
- **THEN** o navegador rejeita a operação sem retornar metadados da aba alvo

### Requirement: Transferência entre janelas respeita contexto

Uma aba SHALL poder ser transferida somente para janela autorizada do mesmo perfil e partição compatível; transferências entre perfis ou entre sessão comum e privada SHALL ser recusadas.

#### Scenario: Transferência no mesmo perfil
- **WHEN** o usuário move uma aba para outra janela do mesmo perfil
- **THEN** a aba mantém identidade lógica, estado restaurável e limites de conteúdo, e aparece somente na janela destino

#### Scenario: Transferência entre perfis
- **WHEN** o usuário tenta mover uma aba para janela de outro perfil
- **THEN** a operação falha com motivo acionável e não copia cookies, histórico, grupos, áudio ou conteúdo

### Requirement: Busca global respeita escopo autorizado

O índice de busca de abas SHALL retornar somente abas de janelas do perfil autorizado e SHALL excluir contextos privados de índices persistentes ou superfícies comuns.

#### Scenario: Busca em duas janelas do mesmo perfil
- **WHEN** o usuário busca abas abertas enquanto duas janelas do perfil estão ativas
- **THEN** os resultados incluem ambas as janelas e identificam sua origem sem expor partição ou caminho interno

#### Scenario: Fechar janela privada
- **WHEN** a última janela privada é encerrada
- **THEN** índices, resultados e entradas recentes privadas são removidos e não ficam consultáveis pela janela comum
