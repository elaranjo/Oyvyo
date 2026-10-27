# browser-profile-foundation Specification

## Purpose
Estabelece a identidade e a infraestrutura confiáveis que isolam sessões, armazenamento e operações do navegador por perfil local.

## Requirements

### Requirement: Registry versionado de perfis
O sistema SHALL manter um registry atômico e versionado com IDs opacos e estáveis, nomes visíveis, estado de migração, estado de exclusão e último perfil selecionado, sem usar nomes como caminhos ou identidade.

#### Scenario: Criar metadados de perfil
- **WHEN** um consumidor autorizado solicita um novo perfil com nome válido
- **THEN** o registry cria um ID não derivado do nome e persiste metadados válidos sem criar colisão

#### Scenario: Renomear metadados
- **WHEN** o nome visível de um perfil é alterado
- **THEN** seu ID, namespace, partição e dados permanecem inalterados

#### Scenario: Escrita interrompida
- **WHEN** uma atualização do registry é interrompida antes do commit
- **THEN** a próxima leitura recupera a última versão válida sem aceitar documento parcial

### Requirement: ProfileContext confiável e imutável
Cada janela SHALL possuir um contexto de perfil imutável, e abas, popups, conteúdo em segundo plano e serviços iniciados por essa janela MUST herdar o mesmo contexto salvo quando uma nova janela de outro perfil for criada explicitamente.

#### Scenario: Criar aba em uma janela
- **WHEN** uma janela de um perfil cria uma aba ou popup
- **THEN** o novo conteúdo recebe o mesmo contexto e não pode reatribuir a si próprio a outro perfil

#### Scenario: Duas janelas de perfis diferentes
- **WHEN** dois perfis mantêm janelas abertas simultaneamente
- **THEN** cada operação resolve o contexto da janela proprietária sem depender de um perfil ativo global

### Requirement: Partição persistente exclusiva por perfil
O sistema SHALL resolver uma partição Electron persistente, estável e exclusiva a partir do ID confiável do perfil e MUST NOT aceitar nomes de partição controlados pelo renderer.

#### Scenario: Mesma origem em perfis distintos
- **WHEN** dois perfis acessam a mesma origem
- **THEN** cookies, cache, permissões e armazenamento de site permanecem isolados em partições diferentes

#### Scenario: Tentativa de escolher partição
- **WHEN** um renderer envia um nome de partição ou ID de outro perfil
- **THEN** o valor é ignorado ou rejeitado e nenhuma sessão estrangeira é aberta

### Requirement: Storage factory versionada e profile-scoped
Features persistentes SHALL abrir stores somente por uma factory que exija contexto confiável, tipo de store e versão de schema, mantendo todos os dados sob o namespace do perfil.

#### Scenario: Abrir stores homônimos
- **WHEN** dois perfis abrem o mesmo tipo de store
- **THEN** cada handle lê e grava somente no namespace do perfil que o criou

#### Scenario: Versão de schema incompatível
- **WHEN** um consumidor solicita uma versão não suportada ou encontra migração incompleta
- **THEN** a factory falha de forma explícita sem sobrescrever ou reinterpretar os dados

### Requirement: Migração idempotente para Default
Na primeira inicialização compatível, o sistema SHALL copiar e validar dados globais legados em um perfil `Default`, registrar checkpoints por domínio e marcar conclusão somente após todos os domínios obrigatórios passarem na verificação.

#### Scenario: Migração concluída
- **WHEN** todos os stores legados elegíveis são copiados e validados
- **THEN** o perfil `Default` torna-se utilizável, o marcador final é persistido e reinicializações não duplicam registros

#### Scenario: Falha parcial
- **WHEN** a migração falha após um ou mais checkpoints
- **THEN** dados legados permanecem intactos, o marcador final não é gravado e uma nova execução retoma idempotentemente

#### Scenario: Instalação nova
- **WHEN** não há estado legado nem perfis
- **THEN** um perfil inicial válido é criado sem executar cópias inexistentes

### Requirement: IPC autorizado pelo perfil do sender
Toda operação profile-scoped iniciada por IPC MUST derivar o contexto a partir do `webContents` remetente registrado e MUST NOT confiar em um profile ID fornecido como autoridade pelo renderer.

#### Scenario: Sender válido
- **WHEN** uma janela registrada invoca uma operação profile-scoped
- **THEN** a operação usa o perfil associado ao sender e retorna somente dados desse perfil

#### Scenario: Sender destruído ou desconhecido
- **WHEN** o sender não está registrado, foi destruído ou não pertence a uma janela de navegador válida
- **THEN** a operação é recusada sem revelar existência, IDs, caminhos ou dados de outros perfis

#### Scenario: Payload contém perfil diferente
- **WHEN** um payload tenta direcionar a operação a outro perfil
- **THEN** nenhuma mutação ou consulta estrangeira ocorre e a tentativa produz erro sanitizado

### Requirement: Contrato profile-scoped para features consumidoras
A foundation SHALL fornecer contexto, storage e autorização sem depender de histórico, sessão, favoritos, permissões, downloads, credenciais, omnibox ou settings, permitindo que cada feature consuma o mesmo limite independentemente.

#### Scenario: Feature ainda não instalada
- **WHEN** um tipo de store consumidor não está presente
- **THEN** a foundation inicializa perfis normalmente sem criar dados fictícios ou exigir a feature ausente

#### Scenario: Feature registra seu store
- **WHEN** uma feature compatível registra schema e migração próprios
- **THEN** ela recebe somente handles profile-scoped e não altera a ordem de dependência da foundation
