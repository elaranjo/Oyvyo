## Purpose

Oferece uma página inicial interna rápida e personalizável para pesquisar, retomar destinos úteis e começar cada nova navegação com identidade própria do produto.

## ADDED Requirements

### Requirement: Nova aba interna como destino padrão
Uma nova aba sem destino explícito SHALL abrir uma página interna do navegador, sem depender de rede e sem ser representada como uma origem web externa.

#### Scenario: Criar nova aba
- **WHEN** o usuário cria uma aba sem fornecer URL
- **THEN** a aba abre a página interna de nova aba e recebe foco conforme o contexto da ação

#### Scenario: Uso offline
- **WHEN** o dispositivo está offline e uma nova aba é criada
- **THEN** a página interna continua carregando seus recursos locais e ações disponíveis

#### Scenario: URL explícita
- **WHEN** uma aba é criada para abrir uma URL explícita, como por um link
- **THEN** essa URL é aberta diretamente em vez da página de nova aba

### Requirement: Pesquisa a partir da nova aba
A página de nova aba SHALL oferecer entrada de pesquisa que utiliza o motor configurado e SHALL permitir transferir foco para a omnibox sem manter duas edições concorrentes.

#### Scenario: Confirmar pesquisa
- **WHEN** o usuário confirma texto na pesquisa da nova aba
- **THEN** a aba atual navega usando o motor de busca selecionado

#### Scenario: Atalho para omnibox
- **WHEN** o usuário aciona `Ctrl/Cmd+L` na página de nova aba
- **THEN** o foco passa à omnibox e qualquer lista da página interna é fechada

### Requirement: Atalhos fixados e recentes
A página SHALL exibir atalhos fixados pelo usuário e, quando habilitado e disponível, destinos recentes derivados do histórico local, sem enviar esse conteúdo a serviços externos.

#### Scenario: Fixar atalho
- **WHEN** o usuário adiciona um atalho com título e URL válidos
- **THEN** o atalho aparece na posição escolhida e persiste entre sessões

#### Scenario: Remover ou reordenar atalho
- **WHEN** o usuário remove ou reordena um atalho fixado
- **THEN** a mudança é refletida imediatamente e persistida

#### Scenario: Histórico indisponível
- **WHEN** o histórico local está indisponível ou a exibição de recentes está desativada
- **THEN** a seção de recentes é ocultada sem impedir o uso de pesquisa e atalhos fixados

### Requirement: Personalização mínima e resiliente
O usuário SHALL poder controlar a visibilidade das seções opcionais da nova aba dentro do `ProfileContext` atual, e preferências inválidas SHALL retornar a valores padrão seguros sem impedir a abertura da página ou afetar outro perfil.

#### Scenario: Ocultar recentes
- **WHEN** o usuário desativa a seção de recentes
- **THEN** visitas recentes deixam de aparecer em novas abas posteriores

#### Scenario: Preferência corrompida
- **WHEN** preferências salvas não podem ser interpretadas
- **THEN** a página abre com valores padrão e permite que o usuário configure novamente

#### Scenario: Preferências isoladas por perfil
- **WHEN** duas janelas de perfis distintos configuram visibilidade ou atalhos diferentes
- **THEN** cada nova aba renderiza somente as preferências e atalhos do perfil proprietário

### Requirement: Navegação acessível e responsiva
Todos os controles e atalhos da nova aba SHALL ser alcançáveis por teclado, possuir nomes acessíveis e adaptar a quantidade de colunas à área disponível sem ocultar ações essenciais.

#### Scenario: Navegação por teclado
- **WHEN** o usuário percorre a página por teclado
- **THEN** o foco segue pesquisa, atalhos e personalização em ordem previsível e visível

#### Scenario: Área estreita
- **WHEN** a largura disponível é reduzida
- **THEN** os atalhos reorganizam-se sem sobrepor, cortar ou tornar inacessíveis seus controles
