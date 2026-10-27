## ADDED Requirements

### Requirement: Permissões vinculadas à origem e sessão
Toda verificação ou solicitação de permissão de conteúdo web SHALL derivar a origem e a partição do contexto confiável da navegação, aplicar deny-by-default a contextos inválidos e manter decisões de sites separadas de autorizações do agente.

#### Scenario: Origem declarada diverge do contexto
- **WHEN** uma solicitação apresenta origem diferente do documento ou frame efetivamente solicitante
- **THEN** o navegador usa o contexto confiável e nega a solicitação inconsistente

#### Scenario: Partição comum e privada
- **WHEN** a mesma origem solicita capacidade em partições comum e privada
- **THEN** as decisões e dados de uma partição não concedem acesso à outra

### Requirement: Isolamento de partições privadas
Partições privadas SHALL ser não persistentes, inacessíveis por janelas comuns e destruídas após o encerramento do último contexto que as utiliza, incluindo eventual host transitório limitado a downloads já iniciados. APIs privilegiadas MUST validar a partição antes de consultar ou alterar dados.

#### Scenario: Janela comum tenta consultar partição privada
- **WHEN** uma interface fora da sessão privada solicita dados ou decisões da partição privada
- **THEN** a operação é rejeitada e nenhum dado privado é retornado

#### Scenario: Ciclo de vida privado encerrado
- **WHEN** a última janela privada e qualquer host transitório de downloads terminam
- **THEN** referências privilegiadas à partição, permissões temporárias e metadados de downloads em memória são revogados

#### Scenario: Host transitório tenta ampliar escopo
- **WHEN** um host privado mantido para downloads recebe tentativa de nova navegação, nova permissão ou novo download
- **THEN** a tentativa é rejeitada e somente transferências já existentes podem alcançar estado terminal

### Requirement: Operações de privacidade com escopo validado
Comandos de consulta, revogação e limpeza SHALL aceitar somente origens canônicas, categorias enumeradas e partições autorizadas. O renderer MUST NOT fornecer caminhos de armazenamento, filtros arbitrários ou identificadores internos de sessão.

#### Scenario: Comando válido para origem atual
- **WHEN** a interface solicita operação permitida com origem canônica e categorias reconhecidas
- **THEN** o processo principal executa somente no escopo validado e retorna resultado por categoria

#### Scenario: Escopo malformado
- **WHEN** a interface envia origem inválida, categoria desconhecida ou partição não autorizada
- **THEN** a operação é rejeitada sem alterar dados de navegação
