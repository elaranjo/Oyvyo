## ADDED Requirements

### Requirement: Metadados de produtividade são persistidos com migração

O snapshot de sessão SHALL incluir versão, janela, ordem, seleção, pin, mute, grupos, recolhimento, posição e hints de última ativação, com migração determinística de formatos anteriores.

#### Scenario: Restaurar sessão organizada
- **WHEN** uma sessão válida contém abas fixadas, silenciadas e agrupadas
- **THEN** a restauração reproduz a organização, a ordem, as janelas e a aba ativa sem duplicar entradas

#### Scenario: Snapshot antigo
- **WHEN** o store contém abas sem campos de produtividade
- **THEN** a migração aplica defaults não fixados, não silenciados e sem grupo, preserva destinos válidos e grava o novo formato somente após validação

#### Scenario: Migração inválida
- **WHEN** um campo novo tem tipo, cor, ordem, janela ou grupo inconsistente
- **THEN** o campo inválido é descartado ou normalizado conforme regra segura, as demais abas são restauradas e o diagnóstico não contém credenciais

### Requirement: Snapshots de sessão são transacionais entre janelas

Uma alteração que afete mais de uma janela SHALL ser gravada como uma transação versionada, de modo que uma queda durante a escrita preserve o snapshot anterior íntegro ou um novo snapshot completo e validável.

#### Scenario: Mover aba entre janelas
- **WHEN** uma aba é transferida entre duas janelas do mesmo perfil
- **THEN** o snapshot não contém a aba simultaneamente nas duas origens e destinos, nem a perde após reinício

#### Scenario: Escrita interrompida
- **WHEN** o processo termina durante a persistência de uma operação em lote
- **THEN** o próximo início escolhe o último snapshot completo e não restaura uma coleção parcialmente mutada

### Requirement: Lista de abas e janelas fechadas preserva contexto seguro

O navegador SHALL manter uma lista limitada e ordenada de abas e janelas fechadas, com destino sanitizado, janela/grupo restauráveis quando aplicável e sem contexto privado, credenciais ou estado runtime.

#### Scenario: Reabrir várias abas
- **WHEN** o usuário solicita uma entrada composta por várias abas fechadas
- **THEN** as abas são recriadas na ordem registrada, em uma janela compatível, e a entrada é removida somente após sucesso confirmado

#### Scenario: Fechamento privado
- **WHEN** uma aba ou janela privada é fechada
- **THEN** nenhum destino, título, grupo ou relação temporal é persistido na lista comum

#### Scenario: Limpeza de histórico
- **WHEN** o usuário solicita remoção de histórico e dados relacionados
- **THEN** as entradas fechadas correspondentes são removidas do mesmo escopo de perfil, sem tocar outros perfis

### Requirement: Restauração publica estados intermediários válidos

Durante a recuperação, cada snapshot publicado SHALL conter somente abas criadas e validadas, uma seleção possível e uma indicação explícita de recuperação parcial quando algum destino for omitido.

#### Scenario: Destino proibido
- **WHEN** uma aba salva aponta para esquema interno não restaurável, URL com credenciais ou contexto inexistente
- **THEN** essa entrada é omitida ou substituída por destino interno seguro, sem impedir as demais abas

#### Scenario: Falha individual
- **WHEN** uma BrowserView falha ao ser recriada
- **THEN** a recuperação continua para as outras abas, reporta a falha e não publica a aba quebrada como ativa
