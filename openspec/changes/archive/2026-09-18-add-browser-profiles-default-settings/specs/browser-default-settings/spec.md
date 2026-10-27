## Purpose

Define as preferências canônicas de startup, páginas iniciais, busca, downloads, aparência e integração do navegador, independentemente dos consumidores dessas preferências.

## ADDED Requirements

### Requirement: Política canônica de startup
Cada perfil SHALL possuir exatamente uma política de startup entre `new-tab`, `home-pages` e `restore`; `home-pages` SHALL conter uma lista ordenada de uma ou mais URLs seguras quando selecionada.

#### Scenario: Abrir nova aba
- **WHEN** a política do perfil é `new-tab`
- **THEN** o bootstrap solicita uma única nova aba ao provider interno disponível

#### Scenario: Abrir páginas iniciais
- **WHEN** a política é `home-pages`
- **THEN** o bootstrap abre cada URL validada de `home-pages[]` uma vez e na ordem configurada

#### Scenario: Restaurar sessão
- **WHEN** a política é `restore`
- **THEN** o bootstrap solicita restauração ao provider de sessão disponível e usa fallback explícito para nova aba se esse provider não estiver instalado ou não possuir sessão

#### Scenario: Configuração inconsistente
- **WHEN** `home-pages` é escolhida com lista vazia ou URL insegura
- **THEN** a alteração é rejeitada e a política anterior permanece válida

### Requirement: Catálogo e seleção canônicos de motor de busca
Cada perfil SHALL armazenar um provider de busca selecionado a partir de um catálogo validado de nome, template HTTPS e placeholder único de consulta codificada.

#### Scenario: Salvar provider válido
- **WHEN** o usuário seleciona ou configura um template válido
- **THEN** a preferência é persistida e uma API pura produz a URL esperada para uma consulta de teste

#### Scenario: Omnibox ausente
- **WHEN** nenhuma omnibox avançada está instalada
- **THEN** catálogo, seleção, validação e testes do motor de busca continuam completos e utilizáveis por consumidores futuros

### Requirement: Preferências canônicas de download
Cada perfil SHALL armazenar diretório padrão validado e a política `ask-every-time`, sem assumir ownership do ciclo de vida de downloads.

#### Scenario: Definir destino
- **WHEN** o usuário escolhe um diretório permitido e altera a política de confirmação
- **THEN** as preferências são persistidas e expostas por contrato profile-scoped

#### Scenario: Gerenciador de downloads ausente
- **WHEN** a feature de downloads ainda não está instalada
- **THEN** a configuração pode ser concluída e testada sem criar download fictício ou depender de `will-download`

### Requirement: Preferências de conteúdo
O navegador SHALL armazenar família/tamanho de fonte e zoom padrão por perfil dentro de limites utilizáveis, expondo resolução em camadas para consumidores.

#### Scenario: Salvar aparência
- **WHEN** valores válidos são salvos
- **THEN** a resolução retorna as preferências do perfil para novos conteúdos compatíveis

### Requirement: Integração como navegador padrão
O navegador SHALL consultar o estado real do sistema e permitir solicitar a associação quando suportada, sem representar confirmação externa ou rejeição como sucesso.

#### Scenario: Associação depende do sistema
- **WHEN** a plataforma exige confirmação externa, não suporta ou rejeita a solicitação
- **THEN** a UI apresenta o estado real e instruções aplicáveis
