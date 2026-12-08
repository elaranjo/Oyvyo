## Purpose

Define um ciclo de agente observável e limitado, capaz de decidir ações com contexto atualizado, executar somente ações autorizadas, verificar evidências e continuar ou encerrar sem falso sucesso.

## Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar as fases de montar contexto, obter decisão estruturada, validar comandos, autorizar, executar, observar, verificar efeitos e decidir entre continuar, investigar, recuperar, escalar, aguardar ou finalizar. O runtime SHALL ser a autoridade única dessas transições. A decisão de continuação SHALL usar o estado reconciliado dos passos, e não apenas o `currentStep` informado pelo modelo ou a ocorrência de uma mudança na página.

#### Scenario: Ação concluída com continuação
- **WHEN** comandos válidos de um passo são autorizados e sua evidência confirma o critério
- **THEN** o runtime marca o passo como concluído, atualiza a observação e consulta o modelo para o próximo passo pendente

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e sem trabalho pendente segundo o objetivo verificado
- **THEN** o runtime encerra com sucesso sem executar ação no navegador

#### Scenario: Ciclo completo
- **WHEN** uma interação recebe uma solicitação executável
- **THEN** o runtime percorre contexto, decisão, validação, autorização, execução, observação e verificação antes de avançar ações dependentes

#### Scenario: Decisão baseada em página atual
- **WHEN** o modelo precisa escolher uma ação
- **THEN** recebe conteúdo, regiões, elementos, estados e referências da observação atual

#### Scenario: Estado alterado sem navegação
- **WHEN** uma ação altera um componente sem mudar a URL
- **THEN** o runtime atualiza o contexto e verifica a expectativa antes de pedir o próximo comando dependente

### Requirement: Resultado estruturado de ferramenta
Cada comando executado SHALL produzir resultado com estado operacional, tentativa, timestamps, erro e evidência quando aplicável, disponível para a próxima decisão. A evidência SHALL distinguir execução confirmada, falha operacional e estado inconclusivo da página. A confirmação do efeito esperado e seu impacto SHALL ser registrados separadamente do resultado operacional.

#### Scenario: Resultado disponível
- **WHEN** um comando termina
- **THEN** a próxima decisão recebe seu estado, tentativa, timestamps e evidência, incluindo avaliação do efeito quando disponível

#### Scenario: Ação confirmada por estado
- **WHEN** a ação é executada e o snapshot posterior confirma a mudança esperada
- **THEN** o resultado registra execução e efeito confirmados com evidência do estado

#### Scenario: Ação sem evidência suficiente
- **WHEN** a execução termina mas não é possível observar o efeito
- **THEN** o efeito fica inconclusivo e não avança silenciosamente um passo dependente

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites finitos e separados para planejamento, tentativas de execução, recuperação e operação global. Repetição e limites suaves SHALL provocar revisão e recuperação antes da avaliação de assistência; atingir um teto global SHALL suspender a operação explicitamente preservando o contexto, sem declarar sucesso ou inventar dependência humana. Em conclusão, erro terminal, suspensão, espera humana ou cancelamento, o sistema SHALL notificar IPC liberando o bloqueio interativo da UI. Cancelamento explícito e infraestrutura irrecuperável SHALL impedir novas ações.

#### Scenario: Modelo em loop
- **WHEN** o modelo continua repetindo um passo já concluído após receber o próximo passo exigido
- **THEN** o runtime preserva o histórico, revisa a estratégia e aciona recuperação ou escalonamento dentro dos limites, avaliando assistência somente pela política central

#### Scenario: Cancelamento ou perda de conexão
- **WHEN** o usuário cancela ou o alvo CDP fica indisponível
- **THEN** nenhuma nova ação é iniciada, a interface recebe notificação de desbloqueio e o runtime registra `cancelled` no cancelamento ou reconcilia a conexão dentro de prazo limitado antes de declarar `failed` se irrecuperável

#### Scenario: Limite atingido
- **WHEN** um limite operacional é atingido
- **THEN** um limite suave provoca revisão de progresso e um teto global provoca suspensão explícita sem ações adicionais, preservando a tarefa e sem reiniciar automaticamente o orçamento

#### Scenario: Encerramento normal ou por erro desbloqueia a interface
- **WHEN** a interação do agente finaliza com sucesso ou termina por exceção de execução
- **THEN** o sistema envia o evento de status com `busy: false` e `lastAction: 'idle'` via IPC, restaurando a interatividade do navegador

### Requirement: Progresso incremental
O runtime SHALL emitir eventos ordenados de fases, comandos, retry, permissão, compactação e conclusão.

#### Scenario: Eventos ordenados
- **WHEN** o runtime processa uma rodada
- **THEN** emite eventos observáveis na ordem das fases executadas

### Requirement: Contexto com compactação
O runtime SHALL medir o contexto, preservar objetivo, plano, mensagem atual e resultados recentes, compactando antes de exceder o orçamento.

#### Scenario: Contexto excedente
- **WHEN** o contexto se aproxima do orçamento
- **THEN** o runtime compacta dados antigos e preserva objetivo, plano e resultados recentes

### Requirement: Loop com observação DOM-first
O runtime SHALL usar DOM renderizado, acessibilidade e layout CDP como evidência primária em cada rodada. Visão SHALL ser solicitada sob demanda quando essas fontes não representarem suficientemente o alvo ou o estado necessário à tarefa. A mudança de vision-first para DOM-first é intencional, motivada pela demora e pelos erros frequentes observados no caminho visual.

#### Scenario: Decisão inicial em página visualmente clara
- **WHEN** a tarefa do usuário pode ser resolvida por um controle visível identificado com alta confiança
- **THEN** o modelo recebe esse controle como alvo provável a partir de DOM/acessibilidade/layout atuais, sem exigir inferência visual

#### Scenario: Marcadores não são fonte primária de compreensão
- **WHEN** marcadores Set-of-Marks são gerados
- **THEN** o runtime os apresenta como grounding de ação, não como a descrição principal do que a página significa

#### Scenario: Nova rodada após mudança de estado
- **WHEN** uma ação muda a tela sem mudar a URL
- **THEN** a rodada seguinte começa com nova observação DOM/CDP e invalida grounding anterior incompatível, incluindo coordenadas visuais quando utilizadas

### Requirement: Uso adaptativo de marcadores
O runtime SHALL gerar ou enfatizar marcadores quando houver ambiguidade, baixa confiança, necessidade de clique preciso, falha de ação, ou ausência de provider com visão suficiente.

#### Scenario: Alvo visual ambíguo
- **WHEN** a visão identifica múltiplos candidatos plausíveis para o pedido do usuário
- **THEN** o runtime usa marcadores e evidências adicionais para desambiguar antes de executar

#### Scenario: Ação recuperada após falha
- **WHEN** uma ação baseada em visão falha ou fica inconclusiva
- **THEN** o runtime re-observa a tela, gera grounding atualizado e instrui o modelo a escolher somente alvos da observação atual

#### Scenario: Provider sem visão
- **WHEN** o provider ativo não consegue analisar screenshot
- **THEN** o runtime preserva o caminho primário DOM/acessibilidade/CDP; se a tarefa depender de pixels, informa a limitação sem alegar análise visual

### Requirement: Recuperação por estratégias verificadas
O runtime SHALL distinguir reparos de planejamento, ações executadas, estratégias verificadas e falhas de provider. Falhas locais de inferência, parsing, decisão vazia, conclusão inválida ou repetição SHALL passar pelo mesmo fluxo de recuperação e escalonamento. O agente SHALL usar o modelo externo configurado quando a recuperação local não produzir uma próxima ação fundamentada, respeitando sua disponibilidade e capacidade.

#### Scenario: Planejamento local esgotado
- **WHEN** reparos locais não produzem decisão válida e existe modelo externo adequado disponível
- **THEN** o runtime escala com expectativa, observações e tentativas anteriores antes de considerar assistência por esgotamento

#### Scenario: Sugestão externa ainda não testada
- **WHEN** um modelo externo propõe uma estratégia válida
- **THEN** o runtime a submete à autorização, execução e verificação antes de classificá-la como falha de recuperação

#### Scenario: Provider falhou sem ação
- **WHEN** uma chamada externa falha antes de gerar estratégia válida
- **THEN** o runtime registra falha de provider separadamente e aplica a política de recuperação sem contar uma estratégia como executada

#### Scenario: Resultado pendente após escalonamento
- **WHEN** uma ação de recuperação acabou e existe avaliação pendente
- **THEN** o runtime reconcilia seu efeito antes de aplicar limites de ausência de progresso

### Requirement: Elegibilidade central de assistência
Pedidos de ajuda SHALL ser admitidos por uma política única somente quando houver dependência humana demonstrada ou recuperação fundamentada esgotada, com escalonamento adequado tentado e avaliado ou indisponibilidade explícita, e nenhuma investigação útil e segura restante dentro do orçamento. O pedido SHALL explicar o bloqueio e a contribuição esperada. Permissões SHALL permanecer distintas de assistência.

#### Scenario: Próxima investigação disponível
- **WHEN** a avaliação é inconclusiva mas existe investigação útil e segura disponível
- **THEN** o agente investiga em vez de pedir ajuda somente por baixa confiança

#### Scenario: Pedido prematuro de ajuda após etapa parcial
- **WHEN** o planejador pede ajuda após uma etapa parcial e ainda há uma próxima ação segura sustentada pelo objetivo e pela observação atual
- **THEN** o runtime trata o pedido como saída de planejamento a recuperar, tenta obter a próxima ação por raciocínio local e escala ao modelo externo adequado se necessário, sem solicitar intervenção humana naquele momento

#### Scenario: Informação exclusivamente humana
- **WHEN** falta uma decisão ou informação que somente o usuário pode fornecer
- **THEN** o agente solicita essa contribuição preservando a tarefa, sem executar tentativas inúteis para preencher uma quota

#### Scenario: Recuperação realmente esgotada
- **WHEN** alternativas fundamentadas foram verificadas sem resolver o bloqueio e o escalonamento falhou de forma verificada ou está indisponível
- **THEN** o runtime pode pedir assistência específica, apresentando o bloqueio e preservando o estado para retomada

#### Scenario: Limite suave isolado
- **WHEN** o adaptador atinge um limite suave sem evidência de dependência humana
- **THEN** ele encaminha o evento ao runtime e não abre um pedido de ajuda por decisão própria

### Requirement: Intervenção humana e retomada automática
O runtime SHALL observar intervenção humana durante a tarefa, suspender novas mutações enquanto o usuário atua, invalidar decisões antigas e retomar automaticamente após reconciliar uma observação atual. Orientações SHALL preservar identidade, histórico e limites da tarefa; alterações reais do objetivo SHALL atualizar sua revisão.

#### Scenario: Usuário destrava sem ser solicitado
- **WHEN** o usuário intervém e resolve um passo durante a execução
- **THEN** o agente espera a interação cessar, verifica seu efeito e continua automaticamente do estado reconciliado

#### Scenario: Resposta de modelo durante intervenção
- **WHEN** uma resposta planejada antes da intervenção chega enquanto o usuário altera a página
- **THEN** ela não causa mutação nem sobrescreve o estado reconciliado

#### Scenario: Orientação sem informação nova
- **WHEN** o usuário pede que o agente continue sem fornecer evidência técnica nova
- **THEN** a reconsideração ocorre na mesma tarefa sem apagar tentativas ou restaurar o teto global, e não depende dessa frase para habilitar uma recuperação antes disponível

### Requirement: Conclusão compatível com a entrega solicitada
O runtime SHALL verificar o objetivo e a entrega solicitada antes de concluir a tarefa. Ação confirmada, resposta sem comandos ou citação isolada SHALL NOT bastar quando houver trabalho pendente. A interpretação SHALL ser agnóstica a sites e widgets.

#### Scenario: Busca com resultados como entrega
- **WHEN** o objetivo solicita abrir resultados de uma busca e a evidência confirma esses resultados
- **THEN** o agente pode concluir sem inventar uma obrigação adicional de produzir relatório

#### Scenario: Pesquisa exige resposta
- **WHEN** o objetivo solicita pesquisar e responder uma pergunta
- **THEN** o agente só conclui após produzir a resposta sustentada nas fontes observadas, além de verificar a navegação necessária

#### Scenario: Apenas preenchimento
- **WHEN** um campo foi preenchido mas a entrega solicitada depende de outra ação ainda não executada
- **THEN** o agente mantém o trabalho pendente, reconsidera a próxima ação a partir do objetivo e da página atual e não pede ajuda enquanto houver um passo seguro e fundamentado

### Requirement: Diagnóstico verificável das transições
O runtime SHALL emitir eventos correlacionados que distingam execução, verificação, estratégia, escalonamento, intervenção, assistência, suspensão e conclusão, com razões e evidências sanitizadas suficientes para reconstruir sua ordem.

#### Scenario: Investigação de ajuda prematura
- **WHEN** uma tarefa pede assistência após executar ações
- **THEN** o histórico permite identificar quais ações ocorreram antes da ajuda, quais foram verificadas e qual condição admitiu o pedido, sem expor conteúdo bruto de página ou imagem

### Requirement: Reconciliação proativa da entrega
O runtime SHALL reavaliar o objetivo e a entrega solicitada pelo usuário após cada efeito relevante verificado e sempre que uma observação atual fornecer evidência material para a decisão, sem depender de o planejador propor uma ação `finish`. A avaliação SHALL distinguir `complete`, `pending` e `uncertain`, identificar evidências vinculadas à observação atual e considerar o trabalho ainda exigido pelo objetivo. Mudança de página, comando enviado, campo preenchido ou efeito operacional SHALL NOT provar conclusão por si só.

#### Scenario: Passo parcial sem entrega
- **WHEN** a página mostra que uma parte da tarefa ocorreu, mas a entrega solicitada ainda depende de outra ação segura sustentada pelo objetivo e pela observação
- **THEN** o runtime mantém a tarefa pendente, solicita o próximo passo fundamentado e não abre assistência humana por esse motivo isolado

#### Scenario: Entrega visível sem proposta de conclusão
- **WHEN** a observação atual comprova a entrega pedida, mesmo que o planejador proponha continuar ou não proponha `finish`
- **THEN** o runtime reconhece a entrega de forma independente, interrompe ações desnecessárias e conclui com evidências da observação

#### Scenario: Alteração sem evidência de entrega
- **WHEN** a página ou URL muda, mas a observação não comprova que a entrega foi alcançada
- **THEN** o runtime não trata a mudança como progresso suficiente nem conclui; ele continua a avaliação ou investigação a partir do objetivo pendente

#### Scenario: Busca solicitada apenas como resultados
- **WHEN** o usuário pediu apenas abrir resultados e a observação confirma resultados correspondentes
- **THEN** o runtime pode concluir sem inventar uma obrigação de relatório

#### Scenario: Pesquisa também exige resposta
- **WHEN** o usuário também pediu uma resposta ou síntese
- **THEN** a existência de resultados não basta; a tarefa permanece pendente até que a resposta seja produzida e sustentada por evidências observadas

#### Scenario: Evidência visual necessária para a entrega
- **WHEN** a conclusão depende de interpretar pixels ou conteúdo visual não verificável por evidência textual/estruturada
- **THEN** o runtime encaminha a imagem atual e o objetivo a um modelo com capacidade efetiva de visão e raciocínio; triagem Laya ou descrição textual auxiliar não confirma a entrega visual

#### Scenario: Avaliação inconclusiva
- **WHEN** os dados atuais não permitem decidir se a entrega foi alcançada
- **THEN** o runtime mantém a tarefa aberta e tenta observação ou análise adicional disponível, inclusive escalonamento adequado, sem converter incerteza em conclusão ou pedido imediato de ajuda

### Requirement: Repetição sem progresso exige diagnóstico
Antes de executar uma ação equivalente já tentada sobre evidência materialmente inalterada, o runtime SHALL interromper a repetição automática e acionar diagnóstico e recuperação com o objetivo, as expectativas, as observações e os resultados anteriores da mesma tarefa. Uma nova execução equivalente só SHALL ser autorizada quando evidência nova ou justificativa verificável explicar por que a tentativa pode produzir resultado diferente. Repetição detectada SHALL NOT ser tratada isoladamente como prova de que apenas o usuário pode resolver a tarefa.

#### Scenario: Mesma ação e mesmo estado
- **WHEN** o planejador propõe novamente uma ação equivalente e nenhuma evidência material nova surgiu desde a tentativa anterior
- **THEN** o runtime não reexecuta a ação, solicita uma análise da falha e procura uma estratégia ou observação diferente dentro dos limites

#### Scenario: Ação igual com estado novo
- **WHEN** o estado ou a evidência relevante mudou e a justificativa atual explica por que repetir uma ação equivalente é adequado
- **THEN** o runtime pode autorizar a nova tentativa e verifica seu efeito separadamente

#### Scenario: Estratégia local sem próximo passo
- **WHEN** o raciocínio local não produz diagnóstico ou próxima ação fundamentada após detectar repetição
- **THEN** o runtime escala o mesmo objetivo e histórico para o modelo externo configurado e adequado antes de considerar assistência, se esse modelo estiver disponível

#### Scenario: Recuperação ainda oferece caminho seguro
- **WHEN** a avaliação encontra uma investigação ou ação segura sustentada por evidências atuais
- **THEN** o runtime continua a tarefa pela recuperação em vez de desistir ou pedir ajuda

#### Scenario: Assistência realmente necessária
- **WHEN** a política central confirma dependência exclusiva de informação humana ou esgotamento da recuperação fundamentada e do escalonamento adequado
- **THEN** o runtime solicita a contribuição específica necessária, preservando objetivo, histórico e estado para retomada da mesma tarefa

### Requirement: Checkpoint durável de tarefa
O runtime SHALL persistir estado mínimo versionado por perfil para recuperar tarefas após encerramento inesperado. Recuperação SHALL exigir contexto reconciliado e decisão explícita de retomada após reinício, preservar limites e distinguir ação proposta, autorizada, despachada, confirmada e de resultado desconhecido. Contextos privados SHALL NOT persistir checkpoints em disco. Credenciais, conteúdo bruto de página/formulário e imagens SHALL NOT ser incluídos.

#### Scenario: Crash após despacho
- **WHEN** o processo cai depois do despacho de uma ação e antes de confirmar seu efeito
- **THEN** a recuperação apresenta a tarefa como interrompida, mantém o efeito desconhecido e reobserva antes de qualquer continuação, sem repetir automaticamente a ação

#### Scenario: Contexto original indisponível
- **WHEN** a tarefa recuperada não pode ser associada de forma segura ao perfil, janela e documento atuais
- **THEN** o sistema não executa comandos até resolver a associação com o usuário e obter observação e autorização novas

#### Scenario: Tarefa privada
- **WHEN** uma tarefa opera em janela privada
- **THEN** sua retomada é limitada à sessão em memória e não deixa checkpoint durável após o encerramento do contexto

### Requirement: Estados de tarefa apresentados com precisão
A interface SHALL distinguir execução, verificação, recuperação, escalonamento, assistência, suspensão, cancelamento, falha e conclusão. Espera, assistência e estados terminais SHALL liberar a interação; orientação humana SHALL preservar identidade, histórico e orçamento acumulado, revisando o objetivo somente quando ele mudar.

#### Scenario: Suspensão por orçamento
- **WHEN** o teto global suspende a tarefa
- **THEN** a UI apresenta suspensão e retomada possível, sem marcar a resposta como sucesso nem apagar o contexto

#### Scenario: Orientação sem mudança de objetivo
- **WHEN** o usuário envia orientação como “se vira” durante a tarefa
- **THEN** a tarefa mantém o objetivo e os contadores acumulados e reconcilia a orientação sem exigir devolução manual de controle

### Requirement: Entrada única de automação de produção
A automação do navegador SHALL usar o runtime autoritativo com observações atuais, autorização e resultados correlacionados. Entradas legadas opcionais SHALL NOT encaminhar comandos diretamente ao executor fora desse ciclo. O chat IPC, a observação DOM-first e as capacidades de modelos existentes SHALL ser preservados.

#### Scenario: Chat executa uma tarefa
- **WHEN** o usuário solicita uma ação pelo chat do navegador
- **THEN** a solicitação passa pelo runtime ativo e apenas a ação autorizada correspondente à observação atual chega ao executor

#### Scenario: Configuração antiga de ponte local
- **WHEN** uma instalação mantém variáveis antigas de ponte WebSocket
- **THEN** essas variáveis não abrem um servidor de ações nem conectam um executor a um upstream remoto

### Requirement: Capacidades de memória declaradas com precisão
O produto SHALL apresentar apenas as capacidades de memória implementadas e utilizadas, sem anunciar busca semântica/vetorial ou integração Qdrant a partir de caches locais por substring. Experiências verificadas e dados de histórico utilizados SHALL ser preservados.

#### Scenario: Limpeza do legado de memória
- **WHEN** módulos de memória sem consumidores são retirados
- **THEN** o histórico do navegador e a persistência de experiências verificadas do runtime continuam disponíveis

### Requirement: Continuidade da conversa na tarefa em andamento

O runtime SHALL identificar a contribuição humana indispensável, usar a política de assistência vigente e manter uma pendência respondível no escopo da tarefa. A pergunta SHALL mencionar o dado necessário, o motivo e o próximo passo. Ao receber orientação, o runtime SHALL preservar objetivo, critérios, evidências válidas e orçamento e reavaliar somente o que a intervenção afeta.

#### Scenario: Falta informação exclusivamente humana

- **WHEN** duas turmas atendem aos critérios, a página não informa a preferência pessoal e a inscrição depende dela
- **THEN** o agente pergunta pela turma e aguarda, aceitando tanto uma escolha estruturada quanto texto livre para continuar a mesma tarefa

#### Scenario: Intervenção durante o trabalho

- **WHEN** o usuário pergunta o que já foi encontrado ou pede que o agente confira exercícios práticos antes de escolher
- **THEN** uma consulta de progresso recebe resposta baseada no estado atual e uma nova orientação atualiza a investigação, preservando o limite de horas e a seleção aplicável
- **AND** o chat identifica como a tarefa seguirá e o runtime invalida ações que dependiam da escolha anterior

#### Scenario: O navegador ainda pode avançar

- **WHEN** o cronograma acessível pode esclarecer a carga semanal ou a pessoa já forneceu o dado necessário
- **THEN** o runtime usa a evidência disponível e prossegue sem abrir uma pendência desnecessária

#### Scenario: Resposta tardia ou duplicada

- **WHEN** chegam uma resposta duplicada, um evento de outra conversa ou uma escolha cuja revisão já foi substituída
- **THEN** somente a primeira resposta válida para a pendência atual produz uma transição e nenhuma dessas entradas aplica a escolha a outra tarefa

#### Scenario: Retomada após expiração ou falha de apresentação

- **WHEN** a execução aguarda consentimento e o pedido expira ou não chega à interface
- **THEN** a ação permanece sem despacho, a tarefa conserva o progresso no escopo de recuperação disponível e o usuário pode retomá-la sem reconstruir o objetivo
- **AND** se houver falha em preservar o estado, o chat informa o que conseguiu recuperar e o que precisa ser conferido

### Requirement: Continuação por caminhos de assistência executáveis

O runtime SHALL solicitar contribuição humana segundo a política de elegibilidade vigente e, ao fazê-lo, explicar o que já verificou, a dependência e a consequência de cada caminho disponível. Cada resposta SHALL ser aplicada à interação vigente da mesma tarefa no máximo uma vez, com reobservação quando o caminho depender do estado da página.

#### Scenario: Retomar após intervenção na aba
- **WHEN** uma informação requer login na página e o usuário indica que já entrou
- **THEN** o agente reobserva a aba e só continua a leitura se encontrar evidência de acesso
- **AND** se a dependência persistir, explica o que ainda falta e oferece os caminhos que continuam disponíveis

#### Scenario: Prosseguir com cobertura parcial
- **WHEN** há fontes públicas alternativas ou o objetivo permite pular a fonte bloqueada
- **THEN** o agente oferece os caminhos aplicáveis, executa o escolhido e preserva critérios, orçamento e resultados já obtidos
- **AND** a entrega identifica as fontes puladas ou inacessíveis e a consequente limitação do resultado

#### Scenario: Resposta incompleta, antiga ou duplicada
- **WHEN** o usuário responde ao formulário por controles ou por texto livre
- **THEN** o runtime incorpora os valores válidos à mesma tarefa e, se houver ambiguidade, pergunta somente pelo que falta
- **AND** respostas duplicadas, de outra conversa ou de uma revisão substituída não disparam nova transição
