## ADDED Requirements

### Requirement: Resultado de consentimento atribuído à sua causa

O sistema SHALL distinguir aprovação, recusa explícita, expiração, falha de apresentação, invalidação por mudança de contexto e cancelamento pelo usuário ao longo do fluxo, inclusive na mensagem final do chat. Só uma aprovação explícita e atual vinculada ao pedido poderá liberar a ação classificada como dependente de consentimento.

#### Scenario: Interface não apresentou o pedido

- **WHEN** o canal de consentimento está indisponível ou a entrega do pedido à interface falha
- **THEN** o resultado informa falha de apresentação, conserva a ação sem despacho e oferece retomada quando um canal válido estiver disponível

#### Scenario: Prazo expirado antes da resposta

- **WHEN** o usuário deixa expirar o pedido e volta à conversa
- **THEN** o histórico informa a expiração e se houve despacho, e oferece retomada explícita
- **AND** ao retomar, o agente verifica página, alvo, destino e dados e cria um pedido com nova identidade caso ainda precise de autorização

#### Scenario: Recusa explícita ou cancelamento da tarefa

- **WHEN** o usuário recusa uma ação proposta
- **THEN** o histórico atribui a recusa àquela ação, impede seu despacho e preserva a conversa para outra orientação sem insistir na ação recusada
- **WHEN** o usuário cancela a tarefa
- **THEN** as pendências são encerradas e o chat registra o cancelamento da tarefa

#### Scenario: Aprovação atrasada após mudança da página

- **WHEN** a página, o destino ou os dados revisados mudam antes de chegar a aprovação
- **THEN** o pedido antigo fica inativo, sua aprovação tardia é descartada e o sistema reobserva o contexto antes de solicitar consentimento para a nova ação

#### Scenario: Texto de orientação enquanto há autorização pendente

- **WHEN** o usuário escreve uma correção ou seleciona um item de comparação enquanto existe uma solicitação de envio
- **THEN** a entrada serve à orientação ou seleção e apenas a decisão explícita no controle confiável do pedido vigente pode aprovar o envio
