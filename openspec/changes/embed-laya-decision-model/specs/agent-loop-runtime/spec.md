## MODIFIED Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar as fases de montar contexto, obter decisão estruturada do modelo controlador, validar comandos, autorizar, executar, observar resultados e decidir entre continuar ou finalizar. Quando o modelo de decisão tipada estiver habilitado, o runtime MAY consultá-lo somente em bifurcações fechadas do controle de fluxo, depois que o controlador tiver produzido o plano ou depois que o runtime tiver coletado evidências; o modelo controlador continua sendo a única origem de planos, linguagem e comandos candidatos. A decisão de continuação SHALL usar o estado reconciliado dos passos, e não apenas o `currentStep` informado pelo modelo ou a saída isolada do modelo de decisão.

#### Scenario: Ação concluída com continuação
- **WHEN** comandos válidos de um passo são autorizados e sua evidência confirma o critério
- **THEN** o runtime marca o passo como concluído, atualiza a observação e consulta o modelo para o próximo passo pendente

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e sem trabalho pendente
- **THEN** o runtime encerra com sucesso sem executar ação no navegador

#### Scenario: Ciclo completo
- **WHEN** uma interação recebe uma solicitação executável
- **THEN** o runtime percorre contexto, decisão, validação, autorização, execução e observação

#### Scenario: Decisão baseada em página atual
- **WHEN** o modelo precisa escolher uma ação
- **THEN** recebe conteúdo, regiões, elementos, estados e referências da observação atual

#### Scenario: Estado alterado sem navegação
- **WHEN** uma ação altera um componente sem mudar a URL
- **THEN** o runtime atualiza o contexto antes de pedir o próximo comando

#### Scenario: Gate anterior à execução
- **WHEN** o controlador propõe comandos e o gate ativo escolhe `observe_more`, `request_replan` ou `defer`
- **THEN** o runtime segue somente esse ramo fechado, sem permitir que o gate edite ou crie comandos

#### Scenario: Gate posterior à observação
- **WHEN** a execução termina com evidência atual e o gate ativo escolhe entre `continue`, `retry`, `recover`, `ask`, `complete` ou `defer`
- **THEN** o runtime valida a escolha contra evidências, limites e progresso reconciliado antes de alterar o estado do loop

#### Scenario: Gate indisponível ou inconclusivo
- **WHEN** o modelo de decisão está desligado, em shadow, indisponível ou devolve `defer`
- **THEN** o ciclo produz o mesmo comportamento funcional do fluxo anterior para aquele ponto de decisão

#### Scenario: Conclusão sem evidência
- **WHEN** o gate escolhe `complete` mas o critério de sucesso não possui evidência confirmada
- **THEN** o runtime rejeita a conclusão e segue o tratamento legado de estado inconclusivo
