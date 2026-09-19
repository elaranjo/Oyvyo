## Purpose

Oferece administração e seleção visível de perfis locais sobre a infraestrutura isolada fornecida pela browser profile foundation.

## ADDED Requirements

### Requirement: Ciclo de vida visível de perfis
O navegador SHALL permitir criar, listar e renomear perfis por meio dos contratos da foundation, sem expor IDs, caminhos, partições ou detalhes internos como autoridade ao renderer.

#### Scenario: Criar perfil
- **WHEN** o usuário confirma um nome válido
- **THEN** um perfil é criado pela foundation e aparece no seletor sem alterar a janela atual

#### Scenario: Renomear perfil
- **WHEN** o usuário renomeia um perfil existente
- **THEN** o seletor mostra o novo nome enquanto identidade, partição e dados permanecem os mesmos

### Requirement: Troca abre contexto correto
O navegador SHALL identificar o perfil de cada janela e SHALL abrir ou focalizar uma janela do perfil escolhido em vez de reatribuir uma janela existente.

#### Scenario: Selecionar outro perfil
- **WHEN** o usuário escolhe um perfil diferente
- **THEN** uma janela desse perfil é aberta ou focalizada e a janela de origem mantém seu contexto

#### Scenario: Inicialização posterior
- **WHEN** o navegador inicia e o último perfil selecionado ainda existe
- **THEN** esse perfil é solicitado à foundation para o bootstrap da janela

### Requirement: Exclusão confirmada e segura
O navegador SHALL exigir confirmação, impedir exclusão enquanto o perfil possuir janelas abertas e orquestrar encerramento de recursos antes de solicitar remoção à foundation.

#### Scenario: Perfil em uso
- **WHEN** o usuário tenta excluir um perfil com janela aberta
- **THEN** a operação é bloqueada e a UI identifica as janelas que precisam ser fechadas

#### Scenario: Excluir perfil inativo
- **WHEN** o usuário confirma a exclusão de um perfil sem contextos abertos
- **THEN** o navegador conclui a limpeza por meio da foundation e remove o perfil do seletor somente após sucesso real

#### Scenario: Limpeza falha
- **WHEN** algum recurso impede a exclusão
- **THEN** o perfil permanece visível como pendente/recuperável e a UI permite nova tentativa sem alegar sucesso

### Requirement: Dados exibidos pertencem à janela
Superfícies de perfil e settings SHALL consultar o contexto confiável da janela, e SHALL mostrar somente preferências e metadados autorizados para esse perfil.

#### Scenario: Duas janelas abertas
- **WHEN** janelas de perfis diferentes abrem settings simultaneamente
- **THEN** cada uma lê e grava somente as preferências do próprio contexto
