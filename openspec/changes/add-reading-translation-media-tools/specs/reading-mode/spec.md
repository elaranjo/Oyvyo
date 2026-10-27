## Purpose

Oferece uma representação interna limpa e acessível de artigos elegíveis, preservando o original e isolando conteúdo extraído de privilégios do navegador.

## ADDED Requirements

### Requirement: Elegibilidade e entrada reversível
O navegador SHALL detectar páginas com conteúdo principal legível, indicar quando o modo de leitura está disponível e permitir entrar e retornar à página original sem perder sua URL.

#### Scenario: Página elegível
- **WHEN** uma página carregada contém conteúdo principal reconhecível como artigo
- **THEN** o navegador oferece a ação de modo de leitura

#### Scenario: Página não elegível
- **WHEN** a extração não encontra conteúdo principal suficiente
- **THEN** o navegador não oferece o modo de leitura como ação disponível

#### Scenario: Retornar ao original
- **WHEN** o usuário sai do modo de leitura
- **THEN** a página original volta a ser exibida em sua URL e posição de navegação aplicável

### Requirement: Conteúdo sanitizado e isolado
O modo de leitura MUST renderizar somente conteúdo extraído e sanitizado em uma página interna sem scripts da origem, handlers ativos ou privilégios de aplicação acessíveis ao conteúdo.

#### Scenario: Artigo contém conteúdo executável
- **WHEN** a página original inclui scripts, handlers inline, embeds ou URLs inseguras dentro do artigo
- **THEN** esses elementos são removidos ou neutralizados antes da apresentação interna

#### Scenario: Link no artigo
- **WHEN** o usuário ativa um link preservado no modo de leitura
- **THEN** o navegador trata a navegação como conteúdo web normal, sem conceder privilégios da página interna ao destino

### Requirement: Fidelidade semântica e origem visível
O modo de leitura SHALL preservar título, autoria quando disponível, hierarquia de headings, parágrafos, listas, citações, links e texto alternativo útil, além de identificar a origem do conteúdo.

#### Scenario: Artigo extraído com sucesso
- **WHEN** o modo de leitura é aberto
- **THEN** a apresentação mostra a origem e mantém uma estrutura navegável por tecnologias assistivas

### Requirement: Preferências de leitura
O navegador SHALL permitir ajustar tamanho de texto, largura da coluna, tema e espaçamento, persistindo essas preferências por perfil.

#### Scenario: Ajustar aparência
- **WHEN** o usuário altera uma preferência no modo de leitura
- **THEN** a apresentação é atualizada imediatamente e a escolha é aplicada em artigos subsequentes do perfil

### Requirement: Falha segura de extração
O navegador SHALL manter a página original intacta quando a extração ou sanitização falhar e SHALL comunicar que o modo de leitura não pôde ser aberto.

#### Scenario: Extração falha
- **WHEN** ocorre erro durante a preparação do conteúdo
- **THEN** o navegador permanece na página original e não apresenta conteúdo parcial como artigo concluído
