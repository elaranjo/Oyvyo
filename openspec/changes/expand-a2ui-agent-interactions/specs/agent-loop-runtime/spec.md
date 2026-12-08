## ADDED Requirements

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
