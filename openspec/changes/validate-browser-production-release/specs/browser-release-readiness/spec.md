## Purpose

Definir evidência verificável de compatibilidade, segurança, distribuição e atualização do navegador instalado antes de uma versão pública de produção.

## ADDED Requirements

### Requirement: Matriz real de compatibilidade de navegação

Um candidato a release SHALL executar testes no aplicativo instalado nas plataformas suportadas para navegação, formulários, autenticação, permissões, downloads, impressão/PDF, mídia/captura, teclado/acessibilidade, perfis, privado, falhas e recuperação; simulações de domínio isoladas MUST NOT substituir essa evidência.

#### Scenario: Comportamento no instalador
- **WHEN** a versão candidata roda em uma máquina limpa
- **THEN** os fluxos marcados como obrigatórios na matriz passam e as exceções por plataforma têm justificativa, owner e prazo

#### Scenario: Falha crítica
- **WHEN** uma jornada obrigatória falha no aplicativo instalado
- **THEN** a publicação é bloqueada até correção e repetição do cenário

### Requirement: Atualizações preservam confiança e dados

Atualizações SHALL verificar origem e integridade, apresentar ação e estado claros ao usuário e preservar perfis, cookies, favoritos, histórico e sessão; falha de upgrade MUST permitir recuperação ou rollback definido.

#### Scenario: Atualização válida
- **WHEN** uma versão assinada é oferecida pelo canal autorizado
- **THEN** o usuário recebe caminho claro para instalar e seus dados permanecem disponíveis após reinício

#### Scenario: Artefato adulterado ou upgrade interrompido
- **WHEN** a verificação falha ou atualização é interrompida
- **THEN** a versão adulterada não é executada e a instalação/perfil anterior permanece recuperável

### Requirement: Publicação depende de gates verificáveis

O pipeline SHALL exigir inventário/auditoria atual de bibliotecas, suites automatizadas e nativas, orçamento de performance, assinatura/notarização aplicável, instalação limpa e upgrade por plataforma, verificação de recursos e plano de rollback; ausência de evidência MUST bloquear publicação automática.

#### Scenario: Tag de release
- **WHEN** uma tag é enviada ao fluxo de distribuição
- **THEN** ela só é publicada se os gates para todas as plataformas-alvo aprovarem o mesmo commit e os mesmos hashes de artefatos

#### Scenario: Assinatura ausente
- **WHEN** segredo/certificado exigido não está disponível
- **THEN** o pipeline falha antes de divulgar o instalador como release de produção
