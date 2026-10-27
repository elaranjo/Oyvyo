## Purpose

Permite compreender páginas em outros idiomas com consentimento e transparência sobre processamento, mantendo sempre uma forma confiável de restaurar o original.

## ADDED Requirements

### Requirement: Detecção e oferta de tradução
O navegador SHALL detectar o idioma provável da página e SHALL oferecer tradução quando ele diferir dos idiomas preferidos do perfil, sem iniciar processamento remoto automaticamente.

#### Scenario: Idioma estrangeiro detectado
- **WHEN** o idioma da página difere dos idiomas aceitos do perfil com confiança suficiente
- **THEN** o navegador oferece tradução e identifica os idiomas de origem e destino propostos

#### Scenario: Detecção incerta
- **WHEN** a confiança da detecção não é suficiente
- **THEN** o navegador não inicia tradução automática e permite que o usuário escolha manualmente o idioma de origem

### Requirement: Consentimento informado para processamento remoto
Antes de enviar conteúdo a um provedor remoto, o navegador MUST identificar que o texto sairá do dispositivo, indicar o provedor e obter consentimento aplicável à página ou à preferência explícita do usuário.

#### Scenario: Primeira tradução remota
- **WHEN** o usuário solicita tradução por um provedor remoto sem consentimento vigente
- **THEN** o navegador apresenta o aviso de privacidade antes de transmitir conteúdo

#### Scenario: Usuário recusa envio
- **WHEN** o usuário recusa o processamento remoto
- **THEN** nenhum conteúdo da página é enviado e a página original permanece inalterada

### Requirement: Tradução reversível e estado claro
O navegador SHALL preservar o conteúdo original durante a tradução, indicar que a página está traduzida e permitir alternar para o original sem recarregar ou perder a navegação.

#### Scenario: Tradução concluída
- **WHEN** o provedor retorna uma tradução válida
- **THEN** o navegador apresenta o conteúdo traduzido, mantém estrutura e links utilizáveis e exibe controles para ver o original

#### Scenario: Restaurar original
- **WHEN** o usuário escolhe ver o original
- **THEN** o conteúdo original preservado é restaurado sem nova solicitação ao provedor

#### Scenario: Tradução falha
- **WHEN** a tradução expira, falha ou retorna resultado inválido
- **THEN** o navegador mantém ou restaura o original e apresenta uma falha recuperável

### Requirement: Provider LibreTranslate-compatible configurável
O navegador SHALL usar um adapter HTTP LibreTranslate-compatible configurado com endpoint HTTPS, idiomas suportados, credencial opcional e limites, permitindo desativar tradução por perfil.

#### Scenario: Tradução desativada
- **WHEN** o usuário desativa tradução no perfil
- **THEN** ofertas automáticas deixam de aparecer e nenhuma tradução é iniciada até reativação

#### Scenario: Endpoint inválido
- **WHEN** o endpoint não usa HTTPS ou não satisfaz o contrato configurado
- **THEN** a configuração é rejeitada e nenhum conteúdo é enviado

#### Scenario: Provider indisponível
- **WHEN** health/contract check, autenticação, rede ou request falha
- **THEN** a UI mostra tradução unavailable com ação de configurar/tentar novamente, preserva o original e não usa fallback silencioso

#### Scenario: Servidor compatível
- **WHEN** um servidor LibreTranslate-compatible responde conforme o contrato
- **THEN** o adapter envia segmentos consentidos e reconstrói a resposta validada na ordem original

### Requirement: Minimização de conteúdo enviado
O navegador MUST limitar o conteúdo enviado ao texto necessário para tradução e MUST NOT incluir credenciais, campos de formulário, cookies, armazenamento local ou conteúdo marcado como sensível fora do corpo traduzível.

#### Scenario: Página contém formulário preenchido
- **WHEN** uma tradução remota é solicitada em uma página com dados de formulário
- **THEN** os valores dos controles não integram o payload de tradução
