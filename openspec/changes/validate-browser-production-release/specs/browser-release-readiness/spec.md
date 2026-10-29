## Purpose

Definir escopo, dependências e evidência verificável de compatibilidade, segurança, distribuição e atualização do navegador instalado antes de uma versão pública de produção.

## ADDED Requirements

### Requirement: Inventário de capacidades tem escopo e owner explícitos

Cada release SHALL manter uma matriz de capacidades por versão e plataforma que classifique cada item como obrigatório, condicionado, adiado ou fora de escopo e registre owner, change de origem, dependências, critério de aceite e evidência. Uma capacidade sem decisão explícita MUST NOT ser apresentada como suportada.

#### Scenario: Candidato preparado
- **WHEN** a equipe prepara um candidato de release
- **THEN** a matriz cobre navegação essencial, abas/janelas, perfis e privado, URLs do sistema, fullscreen, formulários/autenticação, popups, arquivos, permissões, certificados, downloads, impressão/PDF, mídia, recuperação, acessibilidade, desempenho, credenciais, importação e atualização

#### Scenario: Capacidade sem decisão
- **WHEN** uma capacidade candidata como extensões, sincronização, reputação de sites, corretor, autofill de endereço/pagamento ou DRM não tem decisão
- **THEN** ela permanece pendente e não é anunciada como disponível nem tratada como obrigação implícita do release

### Requirement: Dependências e critérios de conclusão são verificáveis

O plano de release SHALL declarar a ordem entre fundações e funcionalidades, vincular cada item à change dona e definir uma observação ou artefato que prove sua conclusão. Capacidades dependentes MUST NOT ser aceitas enquanto seus pré-requisitos estiverem incompletos.

#### Scenario: Fundação de segurança pendente
- **WHEN** isolamento de contexto ainda não foi aceito
- **THEN** lifecycle, permissões, downloads e armazenamento de credenciais que dependam desse isolamento não são declarados prontos

#### Scenario: Plano marcado como concluído sem prova de runtime
- **WHEN** tasks ou testes isolados estão verdes, mas não existe evidência requerida no aplicativo instalado
- **THEN** a capacidade permanece não comprovada para produção

### Requirement: Matriz real de compatibilidade de navegação

Um candidato a release SHALL executar testes no aplicativo instalado nas plataformas suportadas para navegação, links externos, formulários e autenticação, permissões, popups, upload/download, impressão/PDF, certificados, mídia/captura, fullscreen, acessibilidade, perfis, privado, falhas e recuperação; simulações de domínio isoladas MUST NOT substituir essa evidência.

#### Scenario: Comportamento no instalador
- **WHEN** a versão candidata roda em uma máquina limpa
- **THEN** os fluxos marcados como obrigatórios na matriz passam e as exceções por plataforma têm justificativa, owner e prazo

#### Scenario: Falha crítica
- **WHEN** uma jornada obrigatória falha no aplicativo instalado
- **THEN** a publicação é bloqueada até correção e repetição do cenário

#### Scenario: Login de terceiro e credenciais
- **WHEN** uma jornada usa OAuth, passkey, vault ou autenticação multifator
- **THEN** a evidência respeita o fluxo aprovado pelo provedor e declara limites por sistema, relying party e backend, sem copiar cookies, senhas ou códigos de outro aplicativo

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
