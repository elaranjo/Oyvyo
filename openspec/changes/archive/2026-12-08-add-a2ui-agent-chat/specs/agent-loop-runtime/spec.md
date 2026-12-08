## ADDED Requirements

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
