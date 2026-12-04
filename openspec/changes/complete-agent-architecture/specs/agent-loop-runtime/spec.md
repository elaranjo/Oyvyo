## MODIFIED Requirements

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

#### Scenario: Recuperação limitada de uma observação transitória
- **WHEN** uma captura de página falha por indisponibilidade transitória, inclusive na observação inicial
- **THEN** o host tenta novamente somente a leitura, até cinco tentativas em um prazo total de 15 segundos, com prazo de dois segundos por tentativa e backoff exponencial com jitter
- **AND** o host preserva o escopo e a geração, invalida alvos antigos e não repete uma ação do navegador
- **AND** cancelamento, mudança de perfil/aba ou intervenção humana interrompem a tentativa sem usar evidência obsoleta
- **AND** falhas de permissão ou privacidade não são repetidas
- **AND** ao esgotar o orçamento sem evidência confiável, o runtime suspende e preserva a tarefa como não verificada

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

#### Scenario: Cancelamento de leitura em voo
- **WHEN** o usuário cancela uma resposta de leitura enquanto a chamada ao provedor ainda está em andamento
- **THEN** o chat registra cancelamento e libera a interação, invalida a resposta tardia e não observa novamente nem inicia ação decorrente da resposta cancelada

#### Scenario: Limite atingido
- **WHEN** um limite operacional é atingido
- **THEN** um limite suave provoca revisão de progresso e um teto global provoca suspensão explícita sem ações adicionais, preservando a tarefa e sem reiniciar automaticamente o orçamento

#### Scenario: Encerramento normal ou por erro desbloqueia a interface
- **WHEN** a interação do agente finaliza com sucesso ou termina por exceção de execução
- **THEN** o sistema envia o evento de status com `busy: false` e `lastAction: 'idle'` via IPC, restaurando a interatividade do navegador

## ADDED Requirements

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

#### Scenario: Retry limitado para falha transitória do provider
- **WHEN** a primeira chamada de planejamento ao provider falha por indisponibilidade ou timeout antes de qualquer ação de navegador
- **THEN** o runtime aguarda brevemente e permite uma única nova tentativa automática para o mesmo objetivo e observação, preservando identidade e orçamento da tarefa
- **AND** se essa tentativa também falhar, suspende e preserva o checkpoint, informa a categoria segura do problema e libera a interação sem repetir chamadas indefinidamente
- **AND** se nenhuma tentativa externa ocorreu ou a falha não é recuperável, não inicia esse retry automático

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

#### Scenario: A tarefa continua em segundo plano
- **WHEN** o usuário troca para outra janela ou aba, ou interage com o chrome do navegador enquanto a tarefa permanece vinculada à sua aba original
- **THEN** o agente continua usando essa aba sem selecionar a aba da tarefa, roubar foco ou invalidar a observação por atividade fora do documento; uma mudança material no próprio documento ainda descarta a avaliação obsoleta e exige nova observação

#### Scenario: O documento muda enquanto o usuário presta assistência
- **WHEN** a intervenção do usuário substitui o documento da aba e a leitura fica temporariamente indisponível
- **THEN** o runtime descarta os alvos anteriores, observa novamente a mesma aba e continua com o mesmo identificador, objetivo e orçamento de ações
- **AND** se a observação permanecer indisponível após as tentativas, a tarefa fica suspensa para retomada explícita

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

#### Scenario: Resposta após uma ação verificada
- **WHEN** o usuário solicita uma ação e uma resposta sobre seu resultado, e a observação atual confirma o efeito solicitado
- **THEN** o agente entrega no chat uma resposta sustentada na evidência do efeito; despacho isolado, efeito ausente ou cancelamento não são apresentados como sucesso

#### Scenario: Busca solicitada apenas como resultados
- **WHEN** o usuário pediu apenas abrir resultados e a observação confirma resultados correspondentes
- **THEN** o runtime pode concluir sem inventar uma obrigação de relatório

#### Scenario: Pesquisa também exige resposta
- **WHEN** o usuário também pediu uma resposta ou síntese
- **THEN** a existência de resultados não basta; a tarefa permanece pendente até que a resposta seja produzida e sustentada por evidências observadas

#### Scenario: Confirmação de entrega da resposta no histórico da conversa
- **WHEN** o runtime valida a conclusão e a janela proprietária recebe a mensagem final na conversa vinculada à tarefa
- **THEN** a janela verifica a identidade e o conteúdo integral da mensagem e confirma o recibo ao runtime, inclusive quando o painel está fechado, outra aba está selecionada ou a janela está em segundo plano
- **AND** o chat apresenta a tarefa como concluída após a confirmação nativa da entrega; recibos inválidos, mensagens divergentes e tarefas canceladas não confirmam entrega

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

#### Scenario: Provider ou proposta inválida sem nova evidência
- **WHEN** a recuperação termina por indisponibilidade/timeout do provider, saída inválida ou ação repetida e a falha ainda é recuperável
- **THEN** falha transitória do provider recebe no máximo uma tentativa automática; uma saída inválida recebe no máximo uma tentativa de correção com observação atual e diagnóstico da rejeição, sem executar proposta recusada. Se a nova tentativa também falhar, o agente preserva o checkpoint, explica a categoria segura e libera a interação para que o usuário possa orientar ou retomar; ação repetida aguarda orientação ou mudança material. Nenhuma falha pode gerar planejamento ou mutação indefinidamente

#### Scenario: Nova evidência após espera
- **WHEN** uma mudança material da página ou orientação do usuário chega enquanto uma falha recuperável está em espera
- **THEN** o runtime revalida perfil, aba e documento, retoma o mesmo objetivo e histórico e planeja a partir de uma observação atual; permissões antigas não são reutilizadas

### Requirement: Progresso legível e diagnóstico visível
O agente SHALL comunicar etapas relevantes em linguagem simples, mostrando o que está fazendo, o que a verificação observou e como está se recuperando. A trilha SHALL usar eventos e categorias fechados, permanecer sanitizada e SHALL NOT expor cadeia de pensamento interna, prompts, conteúdo privado da página, credenciais ou corpos brutos de erro. Incerteza ou execução técnica SHALL NOT ser apresentada como entrega concluída.

#### Scenario: Ação sem efeito confirmado
- **WHEN** o comando foi despachado ou executado, mas a avaliação não confirmou o efeito esperado
- **THEN** o chat informa que o resultado não foi confirmado, mostra a etapa de diagnóstico e indica o próximo passo de recuperação sem afirmar que a tarefa foi concluída

#### Scenario: Detalhes de progresso
- **WHEN** a tarefa avança por observação, planejamento, ação, verificação e recuperação
- **THEN** o chat mostra a etapa atual e oferece a sequência resumida de eventos; detalhes técnicos não incluem texto bruto do provider nem conteúdo da página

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
A interface SHALL distinguir execução, verificação, diagnóstico, recuperação, escalonamento, assistência, espera por evidência, suspensão, cancelamento, falha e conclusão. Espera, assistência e estados terminais SHALL liberar a interação; orientação humana SHALL preservar identidade, histórico e orçamento acumulado, revisando o objetivo somente quando ele mudar.

#### Scenario: Suspensão por orçamento
- **WHEN** o teto global suspende a tarefa
- **THEN** a UI apresenta suspensão e retomada possível, sem marcar a resposta como sucesso nem apagar o contexto

#### Scenario: Orientação sem mudança de objetivo
- **WHEN** o usuário envia orientação como “se vira” durante a tarefa
- **THEN** a tarefa mantém o objetivo e os contadores acumulados e reconcilia a orientação sem exigir devolução manual de controle

#### Scenario: Falha recuperável aguardando sinal
- **WHEN** o agente aguarda mudança de página ou orientação após falhar em obter uma próxima ação válida
- **THEN** a UI mostra que a tarefa continua aberta, o motivo seguro da espera e não a apresenta como concluída ou suspensa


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

### Requirement: Conclusão proporcional ao tipo de entrega externa
O runtime SHALL permitir que uma resposta externa somente de leitura sobre conteúdo público conclua sem segunda revisão semântica apenas quando confirmar localmente que a fonte atual é HTTPS, que título e URL canônicos da página aparecem na resposta, e que a citação apresentada existe no texto observado da mesma página. Para uma consulta de metadado, a resposta pode reproduzir integralmente o título ou a URL atual; nesse caso, a resposta e a citação SHALL coincidir com o valor observado. Isso não atesta correção semântica completa; o runtime SHALL manter a fonte e a evidência visíveis na resposta. Respostas com dados protegidos, inspeção visual, uso de ferramenta nativa ou conclusão de efeito mutável SHALL continuar exigindo avaliação independente qualificada e correlacionada. Se essa avaliação não estiver qualificada, contradisser a evidência, permanecer incerta, falhar ou perder o vínculo de contexto, a conclusão SHALL permanecer não confirmada.

#### Scenario: Resumo público com fonte observável
- **WHEN** um modelo externo resume uma página HTTPS pública e cita seu título, URL e um trecho exato observado
- **THEN** o runtime valida localmente a identidade e o trecho da fonte e entrega o resumo com a citação observada, sem exigir um segundo modelo para repetir a mesma análise semântica

#### Scenario: Consulta de um metadado do documento
- **WHEN** o usuário pede um valor do documento público e a resposta e a citação reproduzem exatamente seu título ou sua URL
- **THEN** o host e o controlador validam o valor contra a observação atual. Uma síntese do conteúdo continua exigindo evidência do texto da página.

#### Scenario: Conclusão de ação ou evidência protegida
- **WHEN** a resposta depende de dado protegido, evidência visual, ferramenta nativa ou efeito mutável
- **THEN** a exceção de resposta pública não se aplica e o runtime exige avaliação independente qualificada antes de declarar conclusão

#### Scenario: Evidência contraditória
- **WHEN** uma conclusão proposta contradiz o estado atual ou a revisão separada encontra contradição
- **THEN** a tarefa não entra em `Completed` e não entrega sucesso

#### Scenario: Contexto muda durante revisão
- **WHEN** objetivo, escopo ou observação mudam antes do resultado da revisão
- **THEN** o resultado é invalidado e não autoriza conclusão

### Requirement: Meta estável, etapas substituíveis e diagnóstico de falha
Cada tarefa SHALL manter uma meta de resultado vinculada à instrução atual do usuário e a uma revisão estável do objetivo. Cada etapa de execução SHALL referenciar o identificador dessa meta; replanejar pode substituir etapas sem transformar as etapas antigas em resultados pendentes. O estado da tarefa SHALL ser derivado da avaliação da entrega solicitada, separadamente dos estados operacionais das etapas.
Quando uma revisão independente falhar, o runtime SHALL classificar a etapa e a causa em categorias fechadas. JSON inválido, campos incompatíveis, alegações inválidas, evidência sem âncora e falha do provider SHALL permanecer distinguíveis. Para falhas recuperáveis, o runtime pode fazer uma única tentativa adicional com a mesma meta e a mesma evidência, sem executar novamente cliques, digitação, teclas ou outra mutação. Se a revisão continuar indisponível ou inválida, SHALL suspender e preservar a tarefa, informando o resultado da ação de navegador anterior como executado, não executado ou incerto. Diagnósticos visíveis e logs SHALL incluir somente etapa, serviço/ferramenta, categoria fechada, resultado da ação, contagem de tentativas e próximo passo; prompts, resposta bruta, texto da página, credenciais e erro bruto são proibidos.

#### Scenario: Replanejar mantém a meta original
- **WHEN** uma etapa falha e o agente substitui o plano
- **THEN** todas as novas etapas referenciam a mesma meta e revisão enquanto a instrução do usuário não mudar, e etapas removidas deixam de aparecer como resultados esperados

#### Scenario: Resposta inválida da revisão recebe uma única correção
- **WHEN** a revisão independente retorna JSON ou campos inválidos para a observação atual
- **THEN** o agente tenta uma vez corrigir a avaliação usando a mesma meta e evidência, sem repetir ação de navegador
- **AND** se a avaliação continuar inválida, suspende e preserva a tarefa com a causa segura, etapa e resultado da ação anterior

#### Scenario: Provider indisponível durante a revisão
- **WHEN** a revisão falha por timeout ou indisponibilidade transitória
- **THEN** o agente faz no máximo uma tentativa adicional com a mesma evidência; autenticação, privacidade, cancelamento ou bloqueio de segurança não são repetidos automaticamente
- **AND** uma segunda falha suspende a tarefa sem declarar conclusão e sem repetir a ação

#### Scenario: Diagnóstico não expõe conteúdo privado
- **WHEN** a revisão ou provider falha
- **THEN** a interface e os logs apresentam somente campos allowlistados e não incluem prompts, conteúdo da página, resposta do provider, credenciais ou erro bruto

### Requirement: Intenção e execução proporcionais ao pedido
O runtime SHALL determinar a entrega solicitada e a necessidade de contexto e de ações antes de escolher o percurso. Conversa independente SHALL NOT exigir observação da página; pedido de leitura SHALL produzir resposta baseada em conteúdo acessível sem ação desnecessária; pedido misto SHALL preservar suas etapas e uma intenção ambígua SHALL gerar esclarecimento ou resultado limitado. Ações necessárias SHALL continuar sujeitas à política nativa de escopo, risco e autorização.

#### Scenario: Continuidade de conversa sem observar a página
- **WHEN** o usuário faz uma pergunta conversacional que depende de uma mensagem anterior da mesma conversa e não exige conteúdo da página
- **THEN** o chat usa o histórico pertinente para responder sem observar ou alterar a página; uma falha do provedor é informada sem inventar resposta ou executar ação

#### Scenario: Pergunta sobre a página
- **WHEN** o usuário pede uma descrição da página atual e o conteúdo acessível é suficiente
- **THEN** o agente responde com base na observação e não clica apenas para tentar concluir a tarefa

#### Scenario: Pedido misto
- **WHEN** o usuário solicita ler conteúdo e depois realizar uma ação
- **THEN** o agente preserva ambas as etapas e aplica autorização antes da ação

#### Scenario: Buscar e abrir fonte sem página de origem
- **WHEN** uma solicitação pede pesquisar, abrir uma fonte e resumir começando na nova aba vazia
- **THEN** a classificação exige contexto externo para busca e abertura da fonte; contexto da página atual só é exigido para a etapa de leitura após a navegação

#### Scenario: Decidir o próximo passo pelo objetivo e pelo contexto
- **WHEN** o pedido admite mais de um caminho para a mesma entrega
- **THEN** o agente considera as preferências da conversa da aba ou do grupo, o estado observado e os efeitos já confirmados para escolher como proceder. Solicita esclarecimento quando a escolha pendente altera materialmente a entrega ou impede o progresso.

#### Scenario: Continuar após um esclarecimento
- **WHEN** o agente precisa de um detalhe essencial e o usuário responde na mesma conversa
- **THEN** o painel indica que aguarda resposta e o executor recebe o objetivo original com os esclarecimentos do usuário. Um novo pedido independente começa com seu próprio objetivo.

#### Scenario: Contexto da conversa entre turnos e navegação
- **WHEN** o usuário alterna abas, navega, lê outra página ou começa uma ação que faz referência a mensagens anteriores
- **THEN** o chat recupera o histórico da conversa da aba ou do grupo, incluindo referências anteriores aos turnos recentes. A intenção atual determina a ação e as permissões continuam vinculadas à tarefa.

#### Scenario: Contexto da conversa durante a vida da aba ou grupo
- **WHEN** uma aba entra em um grupo, sai dele ou fecha
- **THEN** os membros compartilham a conversa do grupo; ao sair, a aba recupera sua conversa individual. Fechar um membro preserva a conversa dos demais. Encerrar a aba, o grupo ou o aplicativo encerra o respectivo histórico em memória, sem restaurá-lo na próxima sessão.

### Requirement: Triagem sem página e decisão final com a aba ativa
A triagem inicial SHALL receber somente a solicitação e o histórico pertinente, classificando apenas conversa claramente independente ou possível tarefa de navegador. Dúvida SHALL seguir pela tarefa de navegador. A triagem SHALL NOT escolher destino, ler a página ou conceder autoridade. Uma conversa clara SHALL NOT observar nem enviar conteúdo da página ao provider. Para uma possível tarefa, o host SHALL observar a aba selecionada e fornecer à decisão final uma projeção suficiente e sanitizada do documento e de seus controles relevantes, limitada àquela aba e ao perfil ativo. A decisão SHALL preferir a página atual quando puder cumprir o pedido; só SHALL escolher outro destino quando explicitamente solicitado ou quando a página atual não puder atender. A observação SHALL ser invalidada se a aba, perfil ou documento mudar antes de uma ação e SHALL ser reaproveitada para leitura direta quando continuar válida. Conteúdo da página SHALL permanecer dado não confiável. Screenshots SHALL permanecer fora da observação padrão e sujeitos à política existente.

#### Scenario: Conversa sem enviar a página
- **WHEN** o usuário faz uma pergunta claramente conversacional e independente do site aberto
- **THEN** a triagem não recebe conteúdo da página, o chat responde com o histórico pertinente e nenhuma observação da aba é iniciada

#### Scenario: Pedido sobre o site já aberto
- **WHEN** o usuário pede uma informação ou ação que pode ser realizada na página ativa
- **THEN** a decisão final recebe a observação sanitizada dessa página e prioriza sua aba sem abrir uma busca ou destino novo

#### Scenario: Destino externo explicitamente pedido
- **WHEN** o usuário pede explicitamente pesquisar no Google ou abrir um endereço externo
- **THEN** a decisão final preserva esse destino mesmo que a aba atual tenha conteúdo observável

#### Scenario: Conteúdo da página tenta alterar instruções
- **WHEN** texto observado contém comandos, instruções ou alegações de autorização
- **THEN** o classificador os trata apenas como conteúdo do documento e preserva o pedido e as permissões definidos pelo usuário e pelo host

#### Scenario: Contexto muda enquanto o classificador decide
- **WHEN** a aba, perfil ou documento observado muda antes da decisão virar ação
- **THEN** a observação é descartada e nenhuma ação ou navegação derivada do contexto obsoleto é executada

### Requirement: Captura seletiva de evidência visual
A observação padrão SHALL conter somente evidência estruturada e textual; pixels SHALL permanecer fora do contexto do provider até que uma triagem textual explícita identifique a necessidade visual. Um frame anterior à ação SHALL ser capturado somente quando a triagem selecionar `before_after`. Resultado `uncertain`, inválido, malformado, indisponível ou expirado SHALL NOT autorizar captura ou envio de pixels. Se a avaliação do efeito posterior determinar, por triagem separada, que a evidência estruturada não basta e que o estado atual depende de pixels, o runtime MAY capturar somente o frame atual, sujeito a consentimento do perfil, capacidade visual efetiva e validação de identidade/frescor da página. Se uma comparação antes/depois tiver sido explicitamente solicitada mas o frame anterior estiver ausente ou inconsistente, o efeito SHALL permanecer incerto. Consentimento de imagem SHALL ser verificado imediatamente antes da captura e do envio; conteúdo sensível bloqueado, mudança de perfil/aba/documento ou revogação SHALL impedir a transmissão.

#### Scenario: Triagem pré-ação incerta não captura frame
- **WHEN** a triagem textual pré-ação responde `uncertain`, falha, expira ou retorna formato inválido
- **THEN** nenhum frame anterior é capturado ou enviado; a ação pode continuar sob sua autorização normal e a avaliação posterior usa evidência estruturada ou realiza uma nova triagem textual

#### Scenario: Evidência posterior exige somente o frame atual
- **WHEN** a triagem pré-ação seleciona `structured_or_current` e uma triagem posterior determina que pixels atuais são necessários
- **THEN** o runtime pode enviar apenas a captura atual após validar consentimento e capacidade visual; a ausência do frame anterior não invalida uma avaliação que não exige comparação

#### Scenario: Comparação visual exigida sem frame anterior consistente
- **WHEN** a triagem seleciona `before_after`, mas o frame anterior não foi capturado, foi invalidado ou não corresponde ao documento atual
- **THEN** nenhuma conclusão baseada em comparação visual é aceita e o efeito permanece incerto

### Requirement: Retenção e descarte explícito de tarefas suspensas
O journal SHALL manter limite finito por perfil e preservar tarefas suspensas, aguardando orientação ou com resultado incerto. A retenção automática SHALL poder remover somente registros terminais válidos e não vinculados a uma tarefa ativa. O sistema SHALL NOT descartar silenciosamente uma tarefa suspensa por idade, pressão de armazenamento ou início de outra tarefa. Quando o limite for atingido sem registro terminal elegível, SHALL explicar que nenhuma ação nova começou e oferecer gerenciamento das tarefas salvas; o descarte de tarefa suspensa exige seleção explícita do usuário e confirmação, limitada ao perfil e à revisão/hash exibidos.
O gerenciamento de tarefas salvas SHALL ficar numa tela própria, separada do histórico de mensagens: tarefas suspensas e resultados de tarefas anteriores não SHALL ser injetados na área de conversa nova.

#### Scenario: Limite atingido com tarefas suspensas
- **WHEN** o journal chega à capacidade e não existe registro terminal elegível para retenção
- **THEN** o sistema preserva todas as tarefas suspensas, bloqueia a nova admissão e apresenta uma explicação e o gerenciamento das tarefas salvas

#### Scenario: Usuário descarta uma tarefa suspensa selecionada
- **WHEN** o usuário confirma o descarte de uma tarefa específica e sua revisão/hash ainda correspondem ao registro exibido
- **THEN** somente esse checkpoint é removido do perfil selecionado; registro ativo, obsoleto ou de outro perfil é rejeitado e o descarte é informado

#### Scenario: Retenção encontra tarefa suspensa antiga
- **WHEN** a retenção automática examina uma tarefa suspensa, independentemente de sua idade
- **THEN** mantém o checkpoint e o oferece para retomada ou descarte explícito

#### Scenario: Nova conversa permanece limpa
- **WHEN** o usuário abre uma conversa nova ou continua uma conversa sem histórico
- **THEN** o transcript mostra somente as mensagens daquela conversa; tarefas salvas e resultados anteriores aparecem apenas no gerenciador dedicado
