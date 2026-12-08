## Purpose

Controlar ações do agente por risco e intenção antes da execução.

## Requirements

### Requirement: Classificação de comandos
Cada comando SHALL ser classificado como leitura, reversível, mutável ou sensível antes da execução. A classificação SHALL pertencer à política única do core Rust; o adaptador Electron SHALL apenas executar comandos autorizados e não poderá reduzir ou substituir a categoria recebida.

#### Scenario: Comando classificado
- **WHEN** um comando chega à política
- **THEN** recebe exatamente uma categoria de risco antes da execução

#### Scenario: Adaptador preserva classificação
- **WHEN** Electron recebe um comando autorizado do sidecar
- **THEN** executa somente a ação e o alvo incluídos no envelope autorizado, preservando a categoria e o identificador da decisão

#### Scenario: Palavra sensível não casa por substring
- **WHEN** a política classifica um alvo como "Passagens", "passo" ou "passaporte"
- **THEN** esses nomes não são marcados como senha pela substring `pass`; termos como `password`, `passcode`, `senha` e `pwd` continuam reconhecidos como indicadores sensíveis

### Requirement: Política de autorização
O sistema SHALL avaliar regras na ordem deny → allow → ask; comandos negados nunca são executados. A avaliação SHALL ser feita pelo sidecar Rust, e Electron SHALL apresentar pedidos de consentimento e devolver a resposta vinculada ao pedido original.

#### Scenario: Comando negado
- **WHEN** uma regra deny corresponde ao comando
- **THEN** o comando é rejeitado e não chega ao executor

#### Scenario: Consentimento encaminhado
- **WHEN** a política decide ask para uma ação
- **THEN** o sidecar suspende essa ação e Electron apresenta ao usuário ação, alvo e risco; só uma resposta válida para o mesmo pedido pode retomá-la

### Requirement: Decisão do usuário e expiração
Solicitações SHALL identificar ação, alvo e risco; rejeição, expiração e cancelamento impedem a execução automática. A resposta SHALL ser correlacionada ao request ID, usuário/sessão e observação de página que originaram a solicitação, e SHALL expirar se o alvo ou geração da página mudar.

#### Scenario: Confirmação expirada
- **WHEN** uma confirmação expira, é rejeitada ou cancelada
- **THEN** a ação não é executada automaticamente

#### Scenario: Página mudou durante o consentimento
- **WHEN** a navegação ou geração da página muda antes do usuário aprovar
- **THEN** a aprovação pendente fica inválida e o sidecar exige nova observação e autorização

#### Scenario: Consentimento visível e falha observável
- **WHEN** uma decisão `ask` é emitida ou expira
- **THEN** a UI mostra o pedido associado à ação e o resultado de aprovação/negação/timeout é registrado como evento observável, sem espera silenciosa nem repetição automática do mesmo comando

### Requirement: Risco pelo efeito e contexto
A classificação SHALL considerar finalidade, efeito previsto, formulário/destino, dados envolvidos e autorização da tarefa, além dos rótulos observados. Um rótulo genérico, tecla Enter, navegação ou clique não SHALL ser classificado como reversível apenas pela primitiva. Dados da página SHALL NOT reduzir unilateralmente o risco. A política deny → allow → ask SHALL preservar recusas e a necessidade de aprovação não coberta pela autorização vigente.

#### Scenario: Confirmação genérica de operação sensível
- **WHEN** “Confirmar” ou Enter pode concluir compra, exclusão, transferência ou envio sensível
- **THEN** a política classifica a consequência e exige autorização compatível antes do despacho, mesmo sem palavra-chave sensível no controle

#### Scenario: Busca comum
- **WHEN** a observação e o objetivo sustentam uma busca sem consequência sensível
- **THEN** a política pode permitir a ação correspondente sem classificar “Passagens” como senha por substring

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

### Requirement: Diferenças e destino visíveis no novo pedido de envio

O sistema SHALL apresentar os valores públicos anteriores e atuais que mudaram desde a última revisão, associar o resumo ao destino e à ação vigentes e manter os campos privados ocultos. Somente a decisão explícita no controle nativo do pedido atual SHALL liberar o despacho.

#### Scenario: Correção antes de aprovar
- **WHEN** o usuário troca a turma Matutina por Noturna durante a revisão
- **THEN** o histórico mostra a mudança de Matutina para Noturna, o novo pedido identifica o destino e uma aprovação tardia do pedido antigo é descartada
- **AND** corrigir dados ou escolher uma opção mantém o envio pendente até a aprovação do pedido atual

#### Scenario: Destino alterado ou dado protegido
- **WHEN** a página muda o destino após a revisão ou um campo privado muda entre propostas
- **THEN** o sistema revalida a ação e o destino e requer nova autorização se houver mudança material
- **AND** valores privados anteriores e atuais permanecem ocultos no resumo, no histórico e na alternativa textual
