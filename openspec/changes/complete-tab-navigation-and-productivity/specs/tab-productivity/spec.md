## Purpose

Oferece organização, descoberta e manipulação segura de sessões com muitas abas, mantendo ações de usuário, teclado, persistência e automação coerentes.

## ADDED Requirements

### Requirement: Operações contextuais de aba

Cada aba SHALL oferecer, quando aplicável, duplicar, fixar ou desafixar, silenciar ou reativar, fechar, fechar outras, fechar à direita e mover. A operação SHALL informar indisponibilidade sem mutar estado parcialmente.

#### Scenario: Duplicar aba navegável
- **WHEN** o usuário duplica uma aba com destino válido
- **THEN** uma nova aba é criada na posição adjacente com o mesmo destino confirmado, sem compartilhar histórico futuro, mensagens, BrowserView ou estado mutável com a origem

#### Scenario: Fechar outras abas
- **WHEN** o usuário confirma fechar outras abas na mesma janela
- **THEN** todas as abas fecháveis dessa janela, exceto a alvo, são encerradas, registradas conforme a política de abas fechadas e a alvo permanece ativa

#### Scenario: Fechar abas à direita
- **WHEN** o usuário solicita fechar à direita de uma aba
- **THEN** somente abas posteriores não fixadas da mesma janela são fechadas, mantendo a ordem e a aba alvo

#### Scenario: Operação sem alvo válido
- **WHEN** uma ação referencia uma aba, janela ou posição inexistente
- **THEN** o navegador retorna erro estruturado, não altera a coleção e mantém o foco no estado anterior

### Requirement: Abas fixadas têm semântica estável

Abas fixadas SHALL ocupar uma região compacta anterior às abas comuns, preservar pin e posição na sessão e exigir uma ação explícita para fechamento acidental pela barra.

#### Scenario: Fixar e desafixar
- **WHEN** o usuário fixa ou desafixa uma aba comum
- **THEN** a aba muda de região, mantém conteúdo e seleção, e a nova posição é publicada e persistida como uma única atualização lógica

#### Scenario: Arrastar através da fronteira de fixadas
- **WHEN** o usuário arrasta uma aba entre a região fixada e a região comum
- **THEN** a operação altera explicitamente o estado de fixação e rejeita ordem que deixe aba comum antes de aba fixada

#### Scenario: Fechamento acidental de fixada
- **WHEN** o usuário usa o botão de fechamento simples em uma aba fixada
- **THEN** o botão não fecha a aba; o fechamento somente ocorre por comando contextual ou lote que inclua explicitamente fixadas

### Requirement: Seleção múltipla e operações em lote

O usuário SHALL poder selecionar abas individuais ou intervalos e executar uma operação em lote com validação de todas as metas antes da mutação.

#### Scenario: Seleção por intervalo
- **WHEN** o usuário seleciona a primeira e a última aba de um intervalo com Shift
- **THEN** todas as abas do intervalo ficam selecionadas, sem alterar a aba ativa até uma ação de ativação ou operação

#### Scenario: Lote com aba ativa
- **WHEN** uma operação em lote fecha a aba ativa e deixa abas válidas
- **THEN** uma aba sobrevivente determinística é ativada, seu conteúdo permanece exibido e o alvo de automação é atualizado antes da conclusão

#### Scenario: Falha parcial de lote
- **WHEN** uma aba alvo deixa de existir ou uma BrowserView falha durante a preparação
- **THEN** nenhuma mutação de metadados é publicada como concluída, o resultado identifica alvos não aplicados e um snapshot autoritativo reconcilia o renderer

### Requirement: Estado de áudio e mute por aba

O domínio de abas SHALL ser o único owner do estado básico `MediaState` por documento, contendo `tabId`, `documentGeneration`, `revision`, `audible` e `muted`.

#### Scenario: Áudio em aba de fundo
- **WHEN** uma aba não ativa começa a produzir áudio
- **THEN** seu indicador de audibilidade aparece sem ativar a aba ou alterar o alvo CDP

#### Scenario: Silenciar sem ativar
- **WHEN** o usuário aciona mute no indicador de uma aba de fundo
- **THEN** o conteúdo dessa aba é silenciado, o snapshot incrementa revisão e a aba ativa permanece inalterada

#### Scenario: Evento obsoleto
- **WHEN** um evento de áudio chega com geração de documento ou revisão anterior
- **THEN** o evento é ignorado e nenhum consumidor observa regressão de `audible` ou `muted`

### Requirement: Busca e alternância de abas abertas

O navegador SHALL oferecer uma lista pesquisável de abas abertas, abrangendo janelas autorizadas e identificando título, URL, janela, grupo, pin e estado de áudio.

#### Scenario: Pesquisar por título ou URL
- **WHEN** o usuário digita uma consulta na busca de abas
- **THEN** são exibidas somente abas cujo título ou URL corresponde, com ranking determinístico que privilegia correspondência exata, aba ativa e recência

#### Scenario: Ativar resultado de outra janela
- **WHEN** o usuário confirma um resultado pertencente a outra janela do mesmo perfil
- **THEN** essa janela é focalizada, a aba é ativada e a busca é fechada somente após a confirmação do estado final

#### Scenario: Fechar pela lista
- **WHEN** o usuário fecha uma entrada na lista pesquisável
- **THEN** a aba é encerrada, os resultados são atualizados e o foco de teclado permanece em uma entrada válida ou na busca

### Requirement: Grupos locais de abas

O usuário SHALL poder criar grupos locais com nome e cor validada, adicionar, remover e reordenar abas, e recolher ou expandir cada grupo.

#### Scenario: Criar e mover para grupo
- **WHEN** o usuário cria um grupo válido e adiciona abas
- **THEN** as abas aparecem sob o cabeçalho do grupo preservando conteúdo, ordem relativa, pin compatível e seleção

#### Scenario: Recolher grupo ativo
- **WHEN** o usuário recolhe um grupo que contém a aba ativa
- **THEN** o cabeçalho permanece visível com indicação da aba ativa, a página não muda e a expansão posterior restaura a apresentação

#### Scenario: Remover última aba
- **WHEN** a última aba de um grupo é removida ou fechada
- **THEN** o grupo vazio é removido e os grupos e abas restantes mantêm ordem, seleção e janela

### Requirement: Overflow e acessibilidade preservam alcance

A barra de abas SHALL manter alvos utilizáveis, tornar a aba ativa visível e oferecer acesso por teclado a todas as abas, grupos, menus e estados de erro.

#### Scenario: Muitas abas
- **WHEN** a quantidade de abas excede a largura disponível
- **THEN** a região comum rola ou abre overflow sem reduzir alvos abaixo do mínimo definido e a aba ativa continua alcançável

#### Scenario: Ativar aba fora da área
- **WHEN** uma aba fora da área visível é ativada por atalho ou busca
- **THEN** a barra desloca-se para a aba ativa e anuncia o novo estado ao leitor de tela

#### Scenario: Redimensionar janela
- **WHEN** a janela é redimensionada
- **THEN** a área de apresentação é recalculada sem alterar ordem, grupos, pin, seleção ou metadados persistíveis

### Requirement: Fechamento da última aba é explícito

Fechar a última aba de uma janela SHALL seguir a política resolvida para o perfil: criar uma nova aba interna ou fechar somente a janela.

#### Scenario: Política de nova aba
- **WHEN** a política determina manter a janela
- **THEN** uma aba interna segura é criada e ativada antes de a operação ser considerada concluída

#### Scenario: Política de fechar janela
- **WHEN** a política determina fechar a janela
- **THEN** somente a janela alvo é encerrada, sem afetar abas de outros perfis ou janelas

### Requirement: Alternância por uso recente é consistente

O navegador SHALL oferecer, quando habilitada a preferência, alternância por ordem de uso recente e SHALL retornar à ordem visual quando a preferência estiver desabilitada.

#### Scenario: Ctrl ou Cmd Tab por recência
- **WHEN** o usuário mantém o modificador de alternância e percorre as abas
- **THEN** a próxima seleção segue a ordem de uso recente publicada, sem duplicar eventos de troca

#### Scenario: Preferência desabilitada
- **WHEN** a preferência de uso recente está desabilitada
- **THEN** a alternância percorre a ordem apresentada na janela e respeita grupos recolhidos sem ocultar a aba selecionada
