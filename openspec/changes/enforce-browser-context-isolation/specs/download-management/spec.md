## ADDED Requirements

### Requirement: Comandos e progresso de download têm owner obrigatório

Toda listagem, atualização e ação de download SHALL validar perfil e partição do sender; contexto ausente, destruído ou incompatível MUST falhar fechado.

#### Scenario: Comando sem contexto
- **WHEN** um renderer envia ID de transferência sem contexto registrado
- **THEN** o download não é aberto, pausado, repetido nem cancelado

#### Scenario: Download em janela secundária
- **WHEN** uma transferência inicia e progride na janela B
- **THEN** o gerenciador autorizado de B recebe progresso e a janela A de outro perfil não recebe nome, caminho ou URL
