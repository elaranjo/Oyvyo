## ADDED Requirements

### Requirement: Interrupção humana sempre acessível
Durante execução do agente, o navegador MUST manter uma ação de interrupção nomeada, focável e acionável por teclado, e SHALL anunciar mudanças entre executando, aguardando permissão, interrompendo, concluído e falhou.

#### Scenario: Interromper pelo teclado
- **WHEN** o agente está executando e o usuário aciona a interrupção por teclado
- **THEN** o pedido de abortamento é aceito imediatamente, o estado de interrupção é anunciado e o controle não depende de interação com a página

#### Scenario: Agente aguarda permissão
- **WHEN** a execução pausa para decisão do usuário
- **THEN** a solicitação é anunciada, recebe foco gerenciado e mantém disponível a ação de cancelar a execução

### Requirement: Bloqueio humano mínimo e explicado
O modo de controle do agente SHALL desabilitar somente operações cuja concorrência comprometa a ação em andamento, SHALL manter leitura e controles seguros disponíveis e SHALL expor o motivo de qualquer indisponibilidade.

#### Scenario: Controle seguro durante execução
- **WHEN** o agente está operando uma aba e uma ação da chrome não interfere no alvo ou na transação atual
- **THEN** essa ação permanece disponível ao usuário

#### Scenario: Operação conflitante
- **WHEN** uma ação humana alteraria o alvo em uso pelo agente de forma insegura
- **THEN** o navegador bloqueia apenas essa ação, comunica o motivo e oferece interromper o agente para retomá-la
