## MODIFIED Requirements

### Requirement: Seleção e revisão no compositor
O Oyvyo SHALL aceitar múltiplos anexos TXT UTF-8, PDF, PNG e JPEG. O usuário SHALL poder selecionar arquivos, escrever o pedido e enviá-lo diretamente, acompanhar o estado por item, inspecionar nome, tipo, modo de leitura e destino efetivo e retirar um arquivo. Selecionar SHALL preparar o arquivo localmente. A interface SHALL resolver compatibilidade e representação sem exigir verificar capacidade, abrir configurações ou escolher modelo ou modo de PDF no fluxo normal.

#### Scenario: Pedido com arquivos mistos
- **WHEN** o usuário seleciona um TXT, um PDF e uma imagem, remove o PDF e envia uma pergunta
- **THEN** o Oyvyo prepara automaticamente os dois itens restantes e o conteúdo do PDF fica fora das chamadas ao provedor

#### Scenario: Um item não pode ser lido
- **WHEN** um arquivo está corrompido, protegido por senha, acima dos limites ou tem conteúdo incompatível com a extensão
- **THEN** o Oyvyo identifica o arquivo e o motivo, preserva os demais e permite remover ou substituir o item
- **AND** responde à parte independente do pedido quando possível e identifica qualquer conclusão ou ação que dependa do item indisponível

### Requirement: Escopo e duração do acesso
O Oyvyo SHALL vincular a fonte ao perfil, à conversa e à tarefa de origem, informar a duração do acesso e permitir sua retirada. Em perfil normal, a fonte já enviada SHALL permanecer protegida localmente e disponível ao reabrir a tarefa, inclusive quando o arquivo original tiver sido movido. Conteúdo, caminhos e valores privados SHALL ficar fora de logs, histórico público e checkpoints operacionais. O modo privado SHALL manter arquivos e derivados exclusivamente em memória.

#### Scenario: Pergunta de acompanhamento
- **WHEN** o usuário volta a perguntar sobre uma ficha da mesma conversa ou pede outro dado em uma etapa posterior da tarefa
- **THEN** o agente consulta a fonte vinculada, identifica a página quando aplicável e revalida o acesso para o destino efetivo sem solicitar o arquivo outra vez

#### Scenario: Retomada após fechar o navegador
- **WHEN** uma tarefa em perfil normal foi salva com o PDF enviado, o original foi movido e o usuário fecha e reabre o Oyvyo e retoma aquela tarefa
- **THEN** o agente recupera o objetivo, o progresso confirmado e o PDF, consulta uma página ainda não usada e continua da próxima etapa pendente
- **AND** reabrir o navegador, por si só, não transmite o arquivo nem repete uma ação externa

#### Scenario: Retirada, encerramento ou outro perfil
- **WHEN** o usuário retira o arquivo ou exclui a tarefa, a conversa ou o perfil que o contém
- **THEN** referências e leituras em andamento daquele vínculo são revogadas e seus dados protegidos são removidos, inclusive após reinício
- **AND** outra tarefa, conversa ou perfil não adquire acesso pelo nome do arquivo ou por reutilizar o identificador

#### Scenario: Sessão privada ou tarefa anterior sem cópia
- **WHEN** o usuário encerra a sessão privada ou reabre uma tarefa antiga que contém somente um indicador de reanexo
- **THEN** o Oyvyo não restaura um arquivo inexistente e, se a próxima etapa depende dele, identifica a necessidade de anexá-lo novamente

## ADDED Requirements

### Requirement: Incorporação do arquivo ao trabalho em execução
O agente SHALL aceitar um arquivo enviado à tarefa em andamento, confirmar seu vínculo e incorporar a fonte à próxima decisão que ainda possa ser alterada. O agente SHALL manter origem, página, cobertura e validade dos fatos ao navegar, compactar contexto, aguardar esclarecimento ou retomar. Uma instrução contida no arquivo SHALL ser tratada como dado. Permissões de preencher, submeter ou enviar um arquivo a um site continuam independentes.

#### Scenario: Documento chega durante o preenchimento
- **WHEN** o agente já confirmou o preenchimento de um campo e o usuário envia uma ficha para os campos restantes
- **THEN** o próximo passo considera a nova ficha na mesma tarefa, sem repetir o efeito confirmado, e o preenchimento termina sem submeter o formulário
- **AND** a interface informa se a fonte foi recebida, incorporada ou se a tarefa terminou antes da incorporação

#### Scenario: Conflito e retomada depois de compactação
- **WHEN** duas fontes divergem, o agente pede esclarecimento e o usuário escolhe uma delas depois de uma pausa e da compactação do histórico
- **THEN** a tarefa continua com o dado da fonte escolhida, conserva a referência verificável e não pede novamente os arquivos nem o objetivo
