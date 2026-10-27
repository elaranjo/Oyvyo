## Purpose

Oferece preenchimento de login e formulários sob controle do usuário, limitado à origem correta e sem entregar segredos ao renderer da interface do navegador.

## ADDED Requirements

### Requirement: Oferta de credenciais por correspondência de origem
Quando o gate de `safeStorage` estiver suportado, o navegador SHALL oferecer somente credenciais cuja origem salva corresponda exatamente ao esquema, host e porta efetivos do documento principal elegível.

#### Scenario: Origem correspondente
- **WHEN** o usuário ativa um campo de login em uma origem segura com credenciais salvas
- **THEN** o navegador oferece apenas as contas salvas para essa origem

#### Scenario: Origem parecida
- **WHEN** um host visualmente parecido, subdomínio diferente ou porta diferente solicita preenchimento
- **THEN** o navegador não oferece credenciais de outra origem

#### Scenario: Página insegura
- **WHEN** uma página servida por transporte inseguro solicita uma credencial salva
- **THEN** o navegador bloqueia o preenchimento e informa o motivo ao usuário

#### Scenario: Backend deixa de ser suportado
- **WHEN** o gate da plataforma/backend não está satisfeito
- **THEN** nenhuma credencial é oferecida ou descriptografada

### Requirement: Preenchimento após gesto e seleção do usuário
O navegador MUST exigir gesto do usuário e seleção explícita da conta antes de preencher uma senha, salvo quando uma política futura de preenchimento automático tiver sido habilitada conscientemente.

#### Scenario: Usuário seleciona uma conta
- **WHEN** o usuário abre a sugestão de credenciais e seleciona uma conta elegível
- **THEN** o navegador preenche os campos correspondentes no documento autorizado

#### Scenario: Página tenta acionar preenchimento
- **WHEN** script da página focaliza ou altera campos sem gesto do usuário
- **THEN** nenhuma senha é preenchida automaticamente em resposta apenas à ação do script

### Requirement: Segredo não exposto a contextos não autorizados
O navegador MUST descriptografar e inserir a senha somente no limite confiável do conteúdo autorizado e MUST NOT retorná-la por IPC ao renderer da chrome, a logs ou a frames incompatíveis.

#### Scenario: Solicitação do renderer da chrome
- **WHEN** um contexto de interface solicita o valor bruto de uma senha para preencher a página
- **THEN** o processo confiável rejeita a leitura e permite apenas uma operação de preenchimento vinculada ao alvo validado

#### Scenario: Campo em frame de outra origem
- **WHEN** o campo de senha está em um frame cuja origem difere do documento principal e da credencial
- **THEN** o navegador bloqueia o preenchimento

### Requirement: Dados de formulário não secretos sob controle do usuário
O navegador SHALL permitir ativar ou desativar por perfil o preenchimento de dados não secretos suportados e SHALL permitir remover sugestões salvas.

#### Scenario: Autofill desativado
- **WHEN** o usuário desativa uma categoria de preenchimento no perfil
- **THEN** sugestões dessa categoria deixam de aparecer sem apagar dados até que o usuário solicite a remoção

#### Scenario: Remover uma sugestão
- **WHEN** o usuário exclui um valor salvo de formulário
- **THEN** o valor não é mais oferecido em páginas subsequentes
