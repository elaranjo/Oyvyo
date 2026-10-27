## Purpose

Protege o ciclo de vida inicial de credenciais por perfil com consentimento explícito e fail-closed quando Electron safeStorage não oferecer backend forte.

## ADDED Requirements

### Requirement: Suporte somente com safeStorage forte
O password manager MUST habilitar persistência e autofill somente quando Electron `safeStorage` estiver disponível e sua proteção efetiva não for `basic`, plaintext ou equivalente não forte conforme a matriz versionada da plataforma.

#### Scenario: Backend forte suportado
- **WHEN** os probes reproduzíveis identificam uma combinação de plataforma/backend marcada como suportada
- **THEN** o cofre pode ser habilitado para o perfil

#### Scenario: Backend basic ou plaintext
- **WHEN** a runtime usa `password-store=basic`, relata plaintext ou corresponde a combinação não suportada
- **THEN** salvar, consultar segredos e autofill permanecem desabilitados e nenhuma credencial é criada

#### Scenario: Capacidade indisponível ou ambígua
- **WHEN** o backend não pode ser identificado ou `safeStorage` está indisponível
- **THEN** a feature falha fechada e a UI informa indisponibilidade sem sugerir que os segredos estão protegidos

### Requirement: Armazenamento protegido por perfil
Em backend suportado, o navegador MUST armazenar senhas somente como payloads produzidos por `safeStorage`, separados por perfil e associados à origem exata e a metadados mínimos.

#### Scenario: Salvar credencial
- **WHEN** o usuário confirma salvamento em origem segura e o backend continua suportado
- **THEN** a senha é criptografada via `safeStorage` e persistida no store do perfil

#### Scenario: Isolamento entre perfis
- **WHEN** dois perfis consultam metadados para a mesma origem
- **THEN** cada perfil recebe somente seus próprios registros

### Requirement: Consentimento para salvar e atualizar
O navegador SHALL detectar submissões elegíveis, mas MUST solicitar consentimento explícito antes de criar ou substituir uma credencial.

#### Scenario: Novo login
- **WHEN** uma autenticação candidata é concluída e não há registro correspondente
- **THEN** o navegador oferece salvar sem persistir antes da confirmação

#### Scenario: Senha alterada
- **WHEN** uma conta salva usa nova senha
- **THEN** o navegador oferece atualizar e mantém a anterior se o usuário recusar

#### Scenario: Nunca salvar
- **WHEN** o usuário escolhe nunca oferecer para uma origem
- **THEN** a decisão permanece no perfil até alteração explícita

### Requirement: Gerenciador inicial sem exposição de segredo
Neste incremento, o gerenciador SHALL listar/pesquisar somente metadados e permitir exclusão confirmada; MUST NOT revelar, copiar, editar ou exportar passwords ou ciphertext.

#### Scenario: Listar credenciais
- **WHEN** o usuário abre o gerenciador
- **THEN** ele vê origem, username mascarável e datas do próprio perfil, sem ação de revelar/copiar/exportar segredo

#### Scenario: Excluir credencial
- **WHEN** o usuário confirma exclusão
- **THEN** metadados e payload protegido são removidos e a credencial deixa de ser oferecida

#### Scenario: Renderer solicita segredo
- **WHEN** qualquer renderer tenta obter password, ciphertext ou exportação
- **THEN** não existe capacidade pública para a operação e a solicitação é recusada

### Requirement: Diagnósticos sem segredos
Logs, testes, telemetria, erros, IPC e estado da UI MUST NOT conter passwords, valores preenchidos ou ciphertext.

#### Scenario: Falha safeStorage
- **WHEN** criptografia ou descriptografia falha
- **THEN** o diagnóstico contém apenas código sanitizado e identificador opaco

### Requirement: Gate reproduzível e versionado
Cada plataforma/backend suportado MUST satisfazer a versão vigente do threat model, checklist automatizável e matriz de testes; mudanças nesses artefatos SHALL produzir decisão reproduzível.

#### Scenario: Nova combinação de plataforma
- **WHEN** uma combinação não consta como suportada na matriz vigente
- **THEN** a feature permanece desabilitada até que evidências exigidas sejam adicionadas e os testes passem
