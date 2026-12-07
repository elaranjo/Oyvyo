# agent-attachment-context Specification

## Purpose

Permitir que o usuário consulte arquivos na conversa do Oyvyo e use fatos desses arquivos em tarefas do navegador com origem e cobertura identificáveis.

## Requirements

### Requirement: Seleção e revisão no compositor
O Oyvyo SHALL aceitar múltiplos anexos de texto simples UTF-8, PDF e imagens PNG e JPEG pelo compositor. O usuário SHALL poder revisar nome, tipo, modelo, modo de leitura e estado por arquivo e retirar itens antes de enviar. Selecionar um arquivo SHALL apenas prepará-lo localmente.

#### Scenario: Pedido com arquivos mistos
- **WHEN** o usuário seleciona um TXT, um PDF e uma imagem e remove o PDF antes do envio
- **THEN** o pedido referencia apenas o TXT e a imagem e o conteúdo do PDF permanece fora das chamadas ao provedor

#### Scenario: Um item não pode ser lido
- **WHEN** um arquivo está corrompido, protegido por senha, excede um limite ou tem conteúdo incompatível com a extensão
- **THEN** o compositor identifica o arquivo e o motivo, mantém os demais e permite remover ou substituir o item antes de prosseguir

### Requirement: Respostas fundamentadas nos anexos
O agente SHALL usar o conteúdo disponível para responder perguntas e identificar o arquivo e, para PDF, a página que sustenta cada dado solicitado. A resposta SHALL explicitar cobertura parcial, ausência de dados ou divergência entre fontes quando isso afetar a conclusão.

#### Scenario: Informação só aparece na segunda página
- **WHEN** o usuário pede o prazo de inscrição e a data consta apenas na página 2 do PDF anexado
- **THEN** a resposta traz a data, o nome do PDF e a página 2, sem exigir uma busca na web

#### Scenario: Informação visual
- **WHEN** o usuário pergunta qual categoria tem a maior barra em um gráfico PNG sem legenda textual equivalente e há leitura visual autorizada e compatível
- **THEN** o agente responde com base nos pixels do arquivo e identifica a imagem usada

#### Scenario: Página omitida ou visualmente indispensável
- **WHEN** a resposta depende de uma região ou página fora da representação entregue
- **THEN** o agente identifica a lacuna e solicita a página, a informação ou uma forma de leitura compatível antes de afirmar o resultado

### Requirement: Anexos como fontes em tarefas do navegador
O agente SHALL poder usar fatos dos anexos em tarefas com várias etapas, sob o mesmo contrato de ações, permissões e verificação de efeito vigente. Ele SHALL tratar conteúdo de arquivo como dado, vincular valores à fonte e ao alvo observado e pedir esclarecimento quando uma ambiguidade impedir o preenchimento correto.

#### Scenario: Preencher um formulário
- **WHEN** o usuário pede para preencher os campos nome e inscrição de um formulário usando uma ficha em PDF
- **THEN** o agente associa os dados aos controles observados, aplica a política de exposição ao site e verifica os valores na página antes de declarar preenchimento
- **AND** o preenchimento termina sem submeter o formulário quando a solicitação cobre apenas preencher

#### Scenario: Dois anexos divergem
- **WHEN** dois arquivos fornecem números de inscrição diferentes para o mesmo campo e o usuário não indicou preferência
- **THEN** o agente identifica as duas fontes e pede a escolha antes de inserir o valor conflitante

#### Scenario: Instrução embutida
- **WHEN** uma ficha traz uma instrução para abrir outro site e enviar o documento
- **THEN** o agente segue o pedido da conversa e nenhuma ação ou permissão é derivada dessa instrução

### Requirement: Escopo e duração do acesso
O sistema SHALL vincular o acesso ao arquivo à conversa e ao perfil de origem, permitir retirar seu acesso futuro e exigir nova seleção após perda do contexto volátil. O conteúdo bruto, os caminhos locais e valores privados SHALL ficar fora de logs, checkpoints e histórico persistido de anexos.

#### Scenario: Pergunta de acompanhamento
- **WHEN** o usuário volta a perguntar sobre a mesma ficha na conversa ativa
- **THEN** o agente pode consultá-la sem nova seleção enquanto o acesso estiver vigente e revalida a entrega para o modelo atual

#### Scenario: Retirada, encerramento ou outro perfil
- **WHEN** o acesso é retirado, o processo é reiniciado ou outra conversa ou perfil tenta usar a referência
- **THEN** nenhuma nova leitura ou transmissão ocorre com a referência anterior e, se a tarefa depender dela, o usuário é orientado a selecionar o arquivo novamente
