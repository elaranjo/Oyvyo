# agent-interactive-chat Specification

## Purpose

Permitir que o usuário acompanhe o trabalho do agente, investigue resultados e participe de decisões na mesma conversa do Oyvyo.

## Requirements

### Requirement: Superfícies interativas A2UI 1.0 na conversa

O chat SHALL renderizar mensagens A2UI 1.0 aceitas pelo catálogo local no turno que as originou, inclusive respostas inteiramente visuais, e permitir interação por teclado. Controles SHALL ter nomes acessíveis e a tarefa SHALL oferecer uma saída legível quando uma superfície estiver indisponível.

#### Scenario: Comparação atualizada durante a leitura

- **WHEN** o agente encontra dois resultados e depois obtém dados de um terceiro
- **THEN** a comparação do mesmo turno exibe os três itens com sua fonte, distingue campos desconhecidos e mantém a seleção anterior vinculada aos itens originais
- **AND** o usuário pode consultar a evidência disponível de cada item, selecionar dois e perguntar sobre eles pelo chat

#### Scenario: Superfície incompatível ou mensagem antiga

- **WHEN** o histórico contém mensagens de texto antigas ou chega uma superfície inválida, de versão incompatível ou com componente desconhecido
- **THEN** o histórico continua legível, o chat apresenta o conteúdo ou a pergunta em texto e conserva o acesso ao fluxo nativo de consentimento quando disponível

#### Scenario: Escolha acessível

- **WHEN** uma pergunta oferece opções de turma
- **THEN** o usuário consegue ler a pergunta e os nomes das opções com tecnologia assistiva, navegar pelo teclado e escolher ou responder com texto livre

### Requirement: Histórico e progresso contextual

O chat SHALL preservar em ordem as descobertas relevantes, perguntas, respostas, correções e decisões sanitizadas da tarefa. O estado atual SHALL indicar o que o agente está fazendo e quem deve agir, agrupando atualizações repetitivas da mesma operação.

#### Scenario: Retorno à conversa após responder

- **WHEN** o usuário responde qual turma deseja e o agente retoma a verificação
- **THEN** a pergunta, a resposta e a consequência permanecem legíveis ao voltar ao painel, e uma nova indicação mostra o que está sendo verificado

#### Scenario: Espera pelo site ou pela pessoa

- **WHEN** o agente espera o cronograma carregar e depois descobre que a turma precisa ser escolhida
- **THEN** o chat primeiro informa que a verificação continuará sozinha e depois destaca qual escolha falta, por que ela importa e como responder

### Requirement: Revisão e resultado observável

O usuário SHALL poder revisar e corrigir os dados propostos antes do despacho. O chat SHALL distinguir preparação, despacho e efeito confirmado segundo a evidência da tarefa.

#### Scenario: Correção durante a revisão

- **WHEN** o usuário corrige a turma no resumo da inscrição
- **THEN** o resumo mostra a turma corrigida, qualquer pedido anterior fica inativo e a autorização aplicável identifica a nova ação e o destino

#### Scenario: Efeito ainda incerto

- **WHEN** houve despacho do formulário mas o site ainda não forneceu confirmação verificável
- **THEN** o chat informa que o envio foi tentado e o resultado continua incerto, conserva o resumo e evita repetir o despacho automaticamente
