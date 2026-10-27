## Purpose

Define a política verificável de suporte, compatibilidade e segurança das bibliotecas e dos binários que compõem o navegador distribuído.

## ADDED Requirements

### Requirement: Dependências distribuídas permanecem suportadas

O navegador SHALL usar versões estáveis e suportadas de todas as bibliotecas diretas e transitivas, runtime Electron/Chromium, toolchain e binários nativos empregados no build e SHALL registrar versão, origem e plataforma de cada artefato distribuído.

#### Scenario: Atualização completa
- **WHEN** um candidato a release é preparado
- **THEN** o inventário de npm, Cargo e artefatos nativos não apresenta biblioteca obsoleta sem plano de atualização documentado e o instalador contém as versões e hashes aprovados

#### Scenario: Versão incompatível ou abandonada
- **WHEN** uma biblioteca atual não oferece versão estável compatível ou suporte de segurança
- **THEN** o release é bloqueado até que ela seja substituída, isolada com correção verificável ou que uma exceção com prazo e responsável seja aprovada e registrada

### Requirement: Advisories são avaliados no uso real

O pipeline SHALL examinar vulnerabilidades de dependências de execução e desenvolvimento e SHALL registrar para cada achado a versão afetada, condição de exploração, caminho de uso, correção ou exceção com prazo. Riscos de severidade alta ou crítica aplicáveis MUST bloquear a publicação enquanto não tratados.

#### Scenario: Advisory aplicável
- **WHEN** a cadeia instalada satisfaz o intervalo vulnerável e a condição é alcançável no navegador, build ou CI
- **THEN** a correção é incorporada e validada antes da publicação

#### Scenario: Advisory condicionado a recurso ausente
- **WHEN** a versão está no intervalo mas a capacidade vulnerável não é usada nem exposta
- **THEN** a avaliação registra evidência e gatilho de reavaliação, sem classificá-lo como exploração confirmada

#### Scenario: Auditoria indisponível
- **WHEN** o registry ou banco de advisories não está acessível
- **THEN** o gate informa resultado inconclusivo e não o apresenta como auditoria aprovada

### Requirement: Instalação e migração de versões são reproduzíveis

O release SHALL ser construído com lockfiles fixados, fontes verificadas e toolchain declarada e MUST preservar navegação, dados de perfil e comportamento de segurança após upgrade.

#### Scenario: Build limpo por plataforma
- **WHEN** a mesma revisão é instalada do zero no ambiente suportado
- **THEN** os binários e dependências resolvidos coincidem com o inventário aprovado e os smokes de navegação/isolamento passam

#### Scenario: Migração de major version
- **WHEN** Electron ou outra biblioteca com mudança incompatível é atualizada
- **THEN** os dados existentes abrem sem migração destrutiva e os recursos dependentes de API nativa continuam funcionando no aplicativo instalado
