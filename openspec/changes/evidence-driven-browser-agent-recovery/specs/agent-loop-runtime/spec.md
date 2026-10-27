## MODIFIED Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar as fases de montar contexto, obter decisão estruturada, validar e autorizar comandos, executar, observar resultados, verificar efeitos e reconciliar o objetivo original antes de continuar ou finalizar. O runtime SHALL ser a autoridade única dessas transições. A decisão SHALL usar o estado reconciliado dos passos e não apenas o `currentStep`, a ocorrência de uma mudança de página ou uma proposta `finish` do modelo.

#### Scenario: Ação concluída com continuação
- **WHEN** comandos válidos de um passo são autorizados e a avaliação confirma seu critério
- **THEN** o runtime marca somente esse passo como concluído, atualiza a observação e consulta o modelo pelo próximo passo pendente

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e o objetivo original está satisfeito por evidência atual
- **THEN** o runtime encerra com sucesso sem executar ação adicional no navegador

#### Scenario: Ciclo completo
- **WHEN** uma interação contém trabalho executável
- **THEN** o runtime percorre contexto, decisão, autorização, execução, observação, verificação e reconciliação do objetivo antes de concluir ou avançar uma ação dependente

#### Scenario: Decisão baseada em página atual
- **WHEN** o modelo precisa escolher uma ação ou avaliar o objetivo
- **THEN** recebe o objetivo original, o estado reconciliado, a observação atual e as evidências e tentativas relevantes

#### Scenario: Mudança de página sem confirmação
- **WHEN** uma ação muda a URL, o DOM ou a imagem da página
- **THEN** o runtime atualiza a observação e verifica se a alteração corresponde à expectativa antes de avançar ou concluir

#### Scenario: Estado alterado sem navegação
- **WHEN** uma ação altera um componente sem mudar a URL
- **THEN** o runtime atualiza o contexto e verifica a expectativa antes de pedir o próximo comando dependente

#### Scenario: Tarefa com etapas distintas
- **WHEN** uma etapa intermediária é concluída, mas ainda falta a operação que produz a entrega solicitada
- **THEN** o runtime mantém o objetivo pendente e planeja essa operação sem pedir ajuda se existir um próximo passo seguro e fundamentado

### Requirement: Resultado estruturado de ferramenta
Cada comando executado SHALL produzir um resultado correlacionado com estado operacional, tentativa, timestamps, erro e evidências disponíveis. O resultado SHALL distinguir execução da ferramenta, efeito esperado e impacto no objetivo; nenhum desses estados poderá ser inferido automaticamente a partir dos demais.

#### Scenario: Resultado disponível
- **WHEN** um comando termina
- **THEN** a próxima decisão recebe seu estado operacional, expectativa, tentativa, timestamps, erro, observação correlacionada e avaliação do efeito quando disponível

#### Scenario: Ação executada sem efeito confirmado
- **WHEN** a ferramenta informa execução concluída, mas a evidência posterior não confirma a expectativa
- **THEN** o efeito permanece não confirmado e nenhum passo dependente ou conclusão avança silenciosamente

#### Scenario: Ação confirmada por estado
- **WHEN** a execução é seguida por evidência atual que confirma a expectativa
- **THEN** o resultado registra separadamente execução e efeito confirmado, com referências à evidência

#### Scenario: Observação inconclusiva
- **WHEN** não é possível observar ou interpretar suficientemente o efeito
- **THEN** o resultado fica incerto, preserva o checkpoint e solicita investigação ou avaliação mais capaz

#### Scenario: Ação sem evidência suficiente
- **WHEN** a execução termina mas não é possível observar o efeito
- **THEN** o resultado fica inconclusivo e não avança silenciosamente um passo dependente

### Requirement: Limites e abortamento seguro
O runtime SHALL impor limites finitos e separados para planejamento, execução, recuperação, escalonamento e duração global. Repetição sem progresso e limites suaves SHALL provocar diagnóstico e recuperação antes de assistência. O runtime SHALL nunca declarar sucesso ou abandonar silenciosamente uma tarefa incompleta; quando um teto impedir novas ações, SHALL preservar o checkpoint e produzir um estado explícito de assistência elegível ou suspensão retomável. Orientação humana SHALL manter a identidade, o objetivo, o ledger, o checkpoint e o orçamento global de ações; pode iniciar uma nova rodada limitada de recuperação, mas SHALL NOT apagar contadores históricos nem renovar o orçamento global. Todo encerramento, espera, assistência ou suspensão SHALL liberar o bloqueio interativo da UI por IPC e WebSocket.

#### Scenario: Repetição sem progresso
- **WHEN** uma ação equivalente é proposta novamente sem nova evidência ou mudança relevante
- **THEN** o runtime bloqueia sua reexecução imediata e encaminha o caso para diagnóstico e recuperação, sem abortar a tarefa nem pedir ajuda por esse único motivo

#### Scenario: Modelo em loop
- **WHEN** o modelo continua repetindo um passo já concluído após receber o próximo passo exigido
- **THEN** o runtime preserva o histórico, revisa a estratégia e aciona recuperação ou escalonamento dentro dos limites, avaliando assistência somente pela política central

#### Scenario: Limite suave atingido
- **WHEN** um limite operacional de planejamento ou tentativa é atingido e ainda há modelo, observação ou estratégia disponível
- **THEN** o runtime revisa a estratégia, escala ou investiga antes de considerar assistência

#### Scenario: Teto global sem resolução
- **WHEN** o teto global é atingido e não resta uma ação segura dentro da política operacional
- **THEN** o runtime preserva objetivo, evidências, tentativas e identidade da tarefa, informa que a tarefa continua incompleta e solicita ajuda quando a contribuição humana puder destravá-la, ou mantém estado explicitamente retomável

#### Scenario: Limite atingido
- **WHEN** um limite operacional é atingido
- **THEN** um limite suave provoca revisão de progresso e um teto global provoca suspensão explícita sem ações adicionais, preservando a tarefa e sem reiniciar automaticamente o orçamento

#### Scenario: Cancelamento ou perda de conexão
- **WHEN** o usuário cancela ou o alvo do navegador fica indisponível
- **THEN** nenhuma ação nova é iniciada, o estado final diferencia cancelamento de falha irrecuperável e a interface recebe a notificação de desbloqueio

#### Scenario: Encerramento, espera ou suspensão desbloqueia a interface
- **WHEN** a interação conclui, falha, aguarda assistência ou é suspensa
- **THEN** o sistema envia `busy: false` e `lastAction: 'idle'` via IPC e WebSocket, liberando a interação com o navegador

#### Scenario: Encerramento normal ou por erro desbloqueia a interface
- **WHEN** a interação do agente finaliza com sucesso ou termina por exceção de execução
- **THEN** o sistema envia o evento de status com `busy: false` e `lastAction: 'idle'` via IPC e WebSocket, restaurando a interatividade do navegador

## ADDED Requirements

### Requirement: Reconciliação proativa do objetivo
O runtime SHALL reavaliar o objetivo original contra evidências atuais após efeitos verificados e transições relevantes, mesmo sem proposta explícita de conclusão do planejador. A avaliação SHALL produzir conclusão comprovada, trabalho pendente com próximo passo fundamentado ou estado incerto que exige investigação ou escalonamento.

#### Scenario: Busca apenas preenchida
- **WHEN** o estado observado contém uma consulta digitada, mas a ação que submete a consulta ainda não ocorreu
- **THEN** o runtime considera a tarefa pendente e continua com uma ação de submissão fundamentada na página atual

#### Scenario: Entrega concluída
- **WHEN** evidência atual satisfaz o pedido original por completo
- **THEN** o runtime conclui sem depender de uma ação `finish` adicional do modelo

#### Scenario: Resultado parcial não satisfaz objetivo maior
- **WHEN** uma navegação ou resultado intermediário ocorre, mas ainda falta informação ou entrega solicitada
- **THEN** o runtime mantém a tarefa pendente e identifica um próximo passo apoiado pelas evidências

#### Scenario: Evidência insuficiente para concluir ou continuar
- **WHEN** não é possível confirmar entrega nem determinar um próximo passo confiável
- **THEN** o runtime mantém o objetivo incerto e aciona investigação, escalonamento ou a política central de assistência

### Requirement: Diagnóstico e aprendizado com tentativas
Quando uma tentativa não confirmar a expectativa ou não fizer progresso material, o runtime SHALL disponibilizar ao próximo raciocínio a ação tentada, sua expectativa, evidência posterior, impacto, hipóteses anteriores e estratégias já testadas. A repetição SHALL exigir evidência nova ou uma justificativa verificável de que a condição mudou. Experiências entre tarefas SHALL ser sanitizadas, ligadas ao seu contexto e tratadas como hipóteses, nunca como regras específicas de site ou garantia de resultado.

#### Scenario: Próxima decisão usa o erro anterior
- **WHEN** uma tentativa falha, é desfeita ou produz efeito contraditório
- **THEN** a decisão seguinte analisa qual transição não ocorreu e propõe outra observação ou estratégia baseada no estado atual

#### Scenario: Ação repetida sem aprendizado
- **WHEN** a proposta repete a mesma ação e hipótese diante de estado materialmente inalterado
- **THEN** o runtime exige diagnóstico ou evidência adicional e não executa a repetição

#### Scenario: Repetição justificada por nova condição
- **WHEN** há evidência de que uma condição relevante mudou e repetir a operação pode agora cumprir a expectativa
- **THEN** o runtime pode autorizar nova tentativa registrando a justificativa e verificando seu resultado

#### Scenario: Memória entre tarefas
- **WHEN** uma experiência verificada é persistida para uso futuro
- **THEN** somente estratégia e resultado sanitizados são armazenados como hipótese contextual, sem páginas, imagens, consultas ou valores de formulário brutos

### Requirement: Escalonamento para raciocínio mais capaz
Quando o raciocínio local falhar, retornar decisão inválida, permanecer incerto sem propor investigação útil ou não identificar próximo passo fundamentado, o runtime SHALL escalar ao modelo de raciocínio maior configurado antes de solicitar ajuda, preservando objetivo, tentativas e evidência atuais. Se a decisão depender de imagem, o escalonamento SHALL usar um modelo com capacidade visual e raciocínio efetivos.

#### Scenario: Raciocínio local sem próximo passo
- **WHEN** o modelo local não resolve o estado nem propõe um próximo passo fundamentado e há um modelo maior configurado
- **THEN** o runtime envia a mesma tarefa e evidência ao modelo maior e mantém a tarefa ativa

#### Scenario: Saída local inválida
- **WHEN** o modelo local falha em transporte, parsing ou contrato de decisão
- **THEN** o runtime registra a falha e escala ou tenta outra investigação permitida antes de considerar assistência

#### Scenario: Escalonamento visual
- **WHEN** a decisão exige interpretação de uma imagem e o avaliador local não consegue resolvê-la
- **THEN** o runtime encaminha a imagem original e o contexto ao modelo externo configurado com entrada visual e raciocínio

#### Scenario: Modelo maior indisponível
- **WHEN** não há modelo maior configurado ou o provider falha sem alternativa
- **THEN** o runtime preserva a tarefa, verifica se resta uma investigação segura e só solicita ajuda se não houver próximo passo viável sem contribuição humana

### Requirement: Intervenção humana e retomada automática
O runtime SHALL monitorar atividade humana na aba durante toda a tarefa, mesmo quando nenhuma ajuda foi solicitada. Ao detectar intervenção, SHALL interromper novas mutações do agente, invalidar planos incompatíveis e reconciliar a observação. Após cessar a atividade humana e estabilizar a página, SHALL retomar automaticamente a mesma tarefa e seu orçamento preservado.

#### Scenario: Intervenção sem pedido de ajuda
- **WHEN** o usuário interage com a página enquanto o agente trabalha sem ter sido solicitado
- **THEN** o runtime pausa ações concorrentes e registra a origem humana da alteração

#### Scenario: Retomada após intervenção
- **WHEN** a atividade humana termina e uma nova observação estável foi obtida
- **THEN** o runtime reconcilia o objetivo e continua a mesma tarefa sem exigir uma mensagem de retomada

#### Scenario: Orientação após uma rodada de recuperação
- **WHEN** o usuário orienta o agente a continuar a mesma tarefa após uma solicitação de assistência
- **THEN** o runtime preserva identidade, objetivo, checkpoint, ledger e orçamento global, registra a orientação e pode iniciar uma nova rodada limitada de inferência sem apagar o histórico acumulado

#### Scenario: Plano antigo após intervenção
- **WHEN** uma resposta atrasada ou plano anterior chega após mudança feita pelo usuário
- **THEN** o runtime rejeita ações incompatíveis com a nova observação e obtém uma decisão atualizada

### Requirement: Elegibilidade central de assistência
Somente o runtime SHALL decidir pedir ajuda. A assistência SHALL ocorrer quando a contribuição humana for necessária ou quando investigações, recuperação e escalonamento aplicáveis não deixarem próximo passo seguro fundamentado. Incerteza isolada, tentativa parcial, erro recuperável ou limite suave não SHALL gerar pedido prematuro.

#### Scenario: Ainda há próximo passo fundamentado
- **WHEN** a tarefa está incompleta, mas há uma investigação, ação segura ou escalonamento configurado disponível
- **THEN** o runtime continua ou escala sem pedir ajuda

#### Scenario: Dependência humana comprovada
- **WHEN** a tarefa depende de informação, decisão, autorização ou ação que somente o usuário pode fornecer
- **THEN** o runtime solicita especificamente essa contribuição e preserva a tarefa para retomada

#### Scenario: Recuperação esgotada sem dependência claramente humana
- **WHEN** as opções configuradas foram avaliadas, não há passo seguro fundamentado e a contribuição humana pode esclarecer o bloqueio
- **THEN** o runtime pede ajuda com resumo do que foi tentado, evidência relevante e pergunta concreta, sem afirmar conclusão
