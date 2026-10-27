# privacy-controls Specification

## Purpose

Oferece controle compreensível sobre dados armazenados por sites, cookies de terceiros e navegação privada isolada, com exclusões verificáveis e sem retenção acidental.

## Requirements

### Requirement: Inventário de dados por site
O navegador SHALL permitir consultar origens que armazenam cookies, cache ou storage e apresentar categorias e tamanho aproximado quando disponível, sem carregar conteúdo das origens.

#### Scenario: Consultar dados do site atual
- **WHEN** o usuário abre o painel de privacidade da origem ativa
- **THEN** vê categorias de dados existentes e ações de limpeza aplicáveis àquela origem

#### Scenario: Consultar visão global
- **WHEN** o usuário abre a gestão global de dados
- **THEN** vê origens pesquisáveis com presença ou volume aproximado de dados

### Requirement: Limpeza seletiva de dados
O usuário SHALL poder remover cookies, cache e storage por origem, por intervalo temporal quando suportado ou de forma total. A interface SHALL informar claramente quais categorias e escopos serão afetados antes da confirmação.

#### Scenario: Limpar origem atual
- **WHEN** o usuário confirma a limpeza de categorias selecionadas para uma origem
- **THEN** somente os dados correspondentes dessa origem e partição são removidos

#### Scenario: Limpar por intervalo
- **WHEN** o usuário seleciona categorias e intervalo temporal
- **THEN** o navegador remove dados elegíveis dentro do intervalo e informa limitações de categorias sem timestamp preciso

#### Scenario: Limpar tudo preservando preferências
- **WHEN** o usuário solicita limpar dados de sites e escolhe preservar preferências do navegador
- **THEN** cookies, cache e storage selecionados são removidos sem apagar configurações globais da aplicação

#### Scenario: Falha parcial de limpeza
- **WHEN** uma categoria não pode ser removida
- **THEN** o navegador informa sucesso parcial e não declara limpeza completa

### Requirement: Política de cookies de terceiros
O navegador SHALL oferecer uma política global inicial para permitir ou bloquear cookies de terceiros e SHALL aplicar alterações a novas operações de armazenamento sem afetar cookies primários necessários à origem ativa.

#### Scenario: Bloqueio habilitado
- **WHEN** a política de bloquear terceiros está ativa e um contexto terceiro tenta gravar cookie
- **THEN** a gravação é bloqueada sem impedir por padrão cookies primários da origem superior

#### Scenario: Política alterada
- **WHEN** o usuário muda a política global
- **THEN** novas solicitações seguem a escolha e a interface explica que dados existentes exigem limpeza separada

### Requirement: Partição privada não persistente
Uma janela privada SHALL usar partição isolada e não persistente, separada de janelas comuns e de outras sessões privadas após encerramento. Ela MUST NOT gravar histórico, snapshot de sessão, abas fechadas, permissões duráveis ou metadados/histórico de downloads.

#### Scenario: Abrir janela privada
- **WHEN** o usuário inicia navegação privada
- **THEN** uma janela identificável usa partição efêmera sem cookies ou storage da sessão comum

#### Scenario: Navegar em janela privada
- **WHEN** páginas são visitadas e permissões temporárias são decididas na janela privada
- **THEN** nenhuma visita, permissão durável ou estado restaurável é escrito no armazenamento persistente

#### Scenario: Encerrar última janela privada
- **WHEN** a última janela ligada à partição privada é fechada sem downloads em andamento
- **THEN** cookies, cache, storage, decisões temporárias e metadados de downloads dessa partição deixam de ser reutilizáveis

#### Scenario: Próxima sessão privada
- **WHEN** uma nova janela privada é aberta após o encerramento da anterior
- **THEN** ela não encontra dados de site, permissões ou histórico de downloads produzidos na sessão privada anterior

#### Scenario: Arquivo baixado em contexto privado
- **WHEN** um download privado conclui e o ciclo privado é encerrado
- **THEN** o arquivo permanece no destino escolhido pelo usuário, mas o navegador descarta origem, URL, caminho registrado, item e histórico associados

#### Scenario: Fechar último contexto com downloads ativos
- **WHEN** o usuário fecha a última janela privada enquanto há downloads em andamento
- **THEN** o navegador solicita escolher entre cancelar as transferências ou mantê-las num host privado transitório sem navegação até estado terminal

#### Scenario: Manter host privado transitório
- **WHEN** o usuário escolhe manter downloads privados ativos
- **THEN** a partição permanece somente para esses downloads, rejeita nova navegação e é destruída com todos os metadados em memória após o último item terminar ou ser cancelado

#### Scenario: Cancelar downloads privados ao fechar
- **WHEN** o usuário escolhe cancelar as transferências no fechamento
- **THEN** o navegador cancela os itens, trata arquivos parciais conforme a política de downloads e destrói o contexto sem persistir metadados

### Requirement: Separação entre dados privados e diagnósticos
Diagnósticos e telemetria do navegador MUST NOT conter URLs completas, consultas, valores de cookies, conteúdo de storage, caminhos/metadados de downloads ou decisões associáveis a uma sessão privada.

#### Scenario: Erro em sessão privada
- **WHEN** ocorre erro operacional durante navegação privada
- **THEN** o diagnóstico registra somente categoria técnica e identificadores efêmeros não correlacionáveis após a sessão

### Requirement: Resultado verificável de operações de privacidade
Cada limpeza ou alteração de política SHALL retornar resultado estruturado por categoria e escopo, e a UI MUST atualizar seu inventário a partir do estado confirmado, não apenas da intenção do usuário.

#### Scenario: Limpeza concluída
- **WHEN** todas as categorias selecionadas são removidas
- **THEN** o inventário atualizado deixa de mostrar esses dados e confirma o escopo concluído

#### Scenario: Limpeza parcialmente concluída
- **WHEN** somente parte das categorias é removida
- **THEN** o inventário mantém as categorias restantes e identifica quais operações falharam
