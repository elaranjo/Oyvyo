## Purpose

Amplia a barra de abas para organizar sessões reais de trabalho com fixação, áudio, busca, grupos, overflow e operações contextuais previsíveis.

## ADDED Requirements

### Requirement: Operações contextuais de aba
Cada aba SHALL oferecer, conforme aplicável, duplicar, fixar ou desafixar, silenciar ou reativar, fechar, fechar outras, fechar à direita e mover para outra posição ou janela.

#### Scenario: Duplicar aba
- **WHEN** o usuário duplica uma aba navegável
- **THEN** uma nova aba é criada ao lado com o mesmo destino, sem compartilhar histórico futuro ou estado mutável da original

#### Scenario: Fechar outras
- **WHEN** o usuário confirma fechar outras abas
- **THEN** todas as abas fecháveis da mesma janela, exceto a selecionada, são encerradas e registradas para recuperação conforme a política de sessão

#### Scenario: Fechar à direita
- **WHEN** o usuário escolhe fechar abas à direita
- **THEN** somente as abas não fixadas posteriores à aba alvo na mesma janela são fechadas

#### Scenario: Operação indisponível
- **WHEN** uma ação não se aplica ao estado atual da aba
- **THEN** ela aparece indisponível ou é omitida e nenhuma mutação parcial ocorre

### Requirement: Abas fixadas têm semântica estável
Abas fixadas SHALL ocupar uma região compacta anterior às abas comuns, preservar seu estado entre sessões e exigir uma ação explícita para fechamento acidental pela barra.

#### Scenario: Fixar aba
- **WHEN** o usuário fixa uma aba comum
- **THEN** ela passa à região de fixadas, mantém conteúdo e estado e sua posição persistida fica restrita a essa região

#### Scenario: Reordenar entre regiões
- **WHEN** uma aba comum é movida para a região fixada ou vice-versa
- **THEN** a operação também altera seu estado de fixação de forma explícita e persistente

#### Scenario: Fechar por gesto simples
- **WHEN** o usuário tenta fechar uma aba fixada por uma ação de fechamento em lote ou botão oculto
- **THEN** a aba permanece aberta salvo quando a ação explicitamente inclui abas fixadas

### Requirement: Estado de áudio e mute por aba
O domínio de tabs SHALL ser o único owner da audibilidade e mute básicos por aba, SHALL publicar esses campos em um `MediaState` revisionado consumível por outras capabilities, e a barra SHALL permitir alternar mute sem ativar a aba.

#### Scenario: Áudio começa em aba de fundo
- **WHEN** uma aba não ativa começa a reproduzir áudio
- **THEN** seu indicador de áudio aparece sem trocar a aba ativa

#### Scenario: Silenciar aba de fundo
- **WHEN** o usuário aciona mute no indicador de uma aba de fundo
- **THEN** o áudio dessa aba é silenciado e o indicador reflete o novo estado

#### Scenario: Reprodução termina
- **WHEN** a aba deixa de produzir áudio
- **THEN** o indicador de reprodução desaparece, preservando o estado de mute configurado

#### Scenario: Consumidor de mídia recebe o estado básico
- **WHEN** uma capability de mídia assina o `MediaState` de uma aba
- **THEN** ela recebe tab ID, document generation, revision, audible e muted do owner de tabs sem manter uma segunda cópia autoritativa desses campos

#### Scenario: Atualização obsoleta de mídia
- **WHEN** um evento possui revision ou document generation anterior ao `MediaState` atual
- **THEN** o domínio de tabs ignora o evento e consumidores não observam regressão de audible ou muted

### Requirement: Busca e alternância de abas abertas
O navegador SHALL oferecer uma lista pesquisável de abas abertas, identificando janela e grupo, ordenada de modo previsível e operável integralmente por teclado.

#### Scenario: Pesquisar por título ou URL
- **WHEN** o usuário digita na busca de abas
- **THEN** a lista mostra abas cujo título ou URL corresponde à consulta

#### Scenario: Ativar resultado
- **WHEN** o usuário confirma uma aba da lista
- **THEN** a janela e a aba correspondentes são ativadas e a busca é fechada

#### Scenario: Fechar pela lista
- **WHEN** o usuário fecha uma aba por sua entrada na lista
- **THEN** a aba é encerrada e os resultados restantes são atualizados sem perder foco de teclado

### Requirement: Grupos locais de abas
O usuário SHALL poder criar grupos locais com nome e cor, adicionar, remover e reordenar abas, e recolher ou expandir cada grupo com estado persistido por sessão.

#### Scenario: Criar grupo
- **WHEN** o usuário agrupa uma ou mais abas e define nome e cor válidos
- **THEN** as abas aparecem sob o novo grupo sem perder conteúdo, ordem relativa ou estado

#### Scenario: Recolher grupo
- **WHEN** o usuário recolhe um grupo que não contém a aba ativa
- **THEN** as abas do grupo deixam de ocupar espaço individual e o cabeçalho continua visível

#### Scenario: Grupo ativo recolhido
- **WHEN** o usuário recolhe o grupo que contém a aba ativa
- **THEN** o cabeçalho preserva indicação da aba ativa e permite reexpandir o grupo sem trocar de página

#### Scenario: Remover última aba do grupo
- **WHEN** a última aba é removida ou fechada
- **THEN** o grupo vazio é removido e as demais abas e grupos mantêm sua ordem

### Requirement: Overflow preserva contexto com muitas abas
A barra SHALL manter a aba ativa visível e todas as abas alcançáveis quando o conjunto excede a largura disponível, sem reduzir alvos abaixo do tamanho mínimo utilizável.

#### Scenario: Muitas abas abertas
- **WHEN** as abas excedem a largura disponível
- **THEN** a barra ativa rolagem ou overflow, mantém a aba ativa visível e oferece acesso às abas fora da área

#### Scenario: Ativar aba fora da área
- **WHEN** uma aba fora da área visível é ativada por atalho ou busca
- **THEN** a barra desloca-se para tornar essa aba visível

#### Scenario: Redimensionar janela
- **WHEN** a janela é redimensionada
- **THEN** a barra recalcula a área disponível sem alterar a ordem, grupo ou seleção das abas

### Requirement: Fechamento da última aba tem resultado consistente
Fechar a última aba comum de uma janela SHALL resultar em uma nova aba interna ou no fechamento da janela conforme a preferência definida, sem deixar uma janela de navegador vazia e inoperante.

#### Scenario: Manter janela aberta
- **WHEN** a preferência determina manter a janela e sua última aba é fechada
- **THEN** uma nova aba interna é criada e ativada na mesma janela

#### Scenario: Fechar janela
- **WHEN** a preferência determina fechar a janela e sua última aba é fechada
- **THEN** somente essa janela é encerrada, preservando abas de outras janelas
