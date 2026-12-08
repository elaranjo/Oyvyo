## MODIFIED Requirements

### Requirement: Seleção e revisão no compositor
O Oyvyo SHALL aceitar múltiplos anexos TXT UTF-8, PDF, PNG e JPEG. O usuário SHALL poder selecionar arquivos, escrever o pedido e enviá-lo diretamente, acompanhar o estado por item, inspecionar nome, tipo, modo de leitura e destino efetivo e retirar um arquivo. Selecionar SHALL preparar o arquivo localmente. Enquanto o texto estiver vazio, o campo SHALL ocupar a altura de uma linha com o espaçamento normal do controle, inclusive ao abrir o painel. A altura SHALL acompanhar o texto e a largura disponível até o limite de expansão. A interface SHALL resolver compatibilidade e representação sem exigir verificar capacidade, abrir configurações ou escolher modelo ou modo de PDF no fluxo normal.

#### Scenario: Pedido com arquivos mistos
- **WHEN** o usuário seleciona um TXT, um PDF e uma imagem, remove o PDF e envia uma pergunta
- **THEN** o Oyvyo prepara automaticamente os dois itens restantes e o conteúdo do PDF fica fora das chamadas ao provedor

#### Scenario: Um item não pode ser lido
- **WHEN** um arquivo está corrompido, protegido por senha, acima dos limites ou tem conteúdo incompatível com a extensão
- **THEN** o Oyvyo identifica o arquivo e o motivo, preserva os demais e permite remover ou substituir o item
- **AND** responde à parte independente do pedido quando possível e identifica qualquer conclusão ou ação que dependa do item indisponível

#### Scenario: Abertura e redimensionamento do campo
- **WHEN** a pessoa abre uma nova conversa com o painel recolhido e o texto vazio, antes de anexar um arquivo
- **THEN** o campo aparece compacto, com o texto de orientação existente e o botão de anexar acessível, e mantém a altura de uma linha depois da animação de abertura
- **AND** anexar ou retirar um arquivo conserva essa altura enquanto o campo continua vazio

#### Scenario: Rascunho com várias linhas
- **WHEN** a pessoa digita ou cola texto com quebras de linha, altera a largura do painel, apaga o texto ou o envia
- **THEN** a altura acompanha as linhas visíveis até o limite, permite rolar texto maior e volta à altura inicial ao ficar vazio
- **AND** redimensionar o campo preserva o texto que a pessoa está editando

## ADDED Requirements

### Requirement: Reutilização da leitura na conversa e na tarefa
O agente SHALL distinguir anexos novos das fontes já vinculadas. Uma mensagem independente SHALL seguir o fluxo comum do chat. Para perguntas relacionadas, o agente SHALL reutilizar a evidência suficiente já disponível, inclusive após compactação e retomada, mantendo origem, página, cobertura e divergências. O provedor SHALL receber conteúdo da fonte apenas quando a informação solicitada exigir uma leitura adicional, limitada à menor parte suficiente disponível. A retirada ou exclusão da fonte SHALL revogar também o acesso aos derivados dessa fonte em leituras futuras.

#### Scenario: Pergunta repetida e mensagem independente
- **WHEN** a pessoa pergunta o prazo indicado em um PDF, pede a mesma data em outro formato e depois envia uma mensagem sobre outro assunto
- **THEN** a segunda resposta usa a data já localizada e cita a página, com zero retransmissões do PDF, de texto bruto da página ou de seus pixels
- **AND** a terceira mensagem segue o fluxo comum, sem chamada ao leitor nem inclusão de conteúdo ou fatos do arquivo

#### Scenario: Novo detalhe ou representação
- **WHEN** uma pergunta posterior exige uma página ainda não consultada ou um detalhe visual que a evidência textual anterior não cobre
- **THEN** o agente consulta a cópia disponível, lê apenas a evidência adicional necessária e registra sua origem e cobertura
- **AND** uma nova pergunta já coberta por essa leitura reutiliza o resultado

#### Scenario: Fontes durante uma tarefa e após reinício
- **WHEN** a pessoa acrescenta uma segunda ficha durante o preenchimento de um formulário e depois retoma o trabalho no perfil normal
- **THEN** os dados já confirmados da primeira ficha continuam disponíveis com suas fontes, o novo arquivo é incorporado uma vez e o agente conserva o progresso do formulário
- **AND** após retirar a segunda ficha, o agente deixa de usar seus dados em novas respostas e pede esclarecimento se o campo restante dependia deles

#### Scenario: Isolamento entre fontes
- **WHEN** um arquivo é substituído por outro de mesmo nome, ou outra conversa ou sessão privada tenta aproveitar a leitura
- **THEN** o agente verifica o vínculo e a versão da fonte antes do uso e nunca atribui ao novo arquivo um fato do arquivo anterior
- **AND** encerrar a sessão privada elimina suas leituras reutilizáveis
