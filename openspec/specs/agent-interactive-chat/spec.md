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

### Requirement: Perguntas compostas com resposta acessível

O chat SHALL permitir que o agente reúna em uma pergunta campos públicos de texto, escolha única, escolha múltipla, marcação booleana, data, hora e número com intervalo. O usuário SHALL poder revisar sua resposta, enviá-la uma vez e usar o compositor como alternativa em linguagem natural.

#### Scenario: Preferências independentes na mesma resposta
- **WHEN** o agente precisa da cidade, dos dias disponíveis e do turno preferido
- **THEN** o usuário pode digitar a cidade, marcar vários dias, escolher um único turno e enviar os valores juntos
- **AND** editar ou marcar um campo mantém a pergunta aberta até o envio explícito

#### Scenario: Data, hora e faixa numérica
- **WHEN** uma pergunta solicita data inicial, horário e carga semanal entre dois limites
- **THEN** o usuário consegue informar data e hora e ajustar ou digitar a carga com precisão, inclusive por teclado
- **AND** um valor inválido ou obrigatório ausente identifica o campo e a correção necessária, conserva os demais valores e impede a entrega parcial

#### Scenario: Tema, foco e alternativa textual
- **WHEN** o usuário percorre o formulário nos temas claro ou escuro
- **THEN** os campos editáveis são distinguíveis em repouso e os controles exibem rótulo, seleção, erro e foco acessíveis
- **AND** se a superfície falhar, a pergunta e as opções continuam legíveis e o usuário pode fornecer os mesmos dados pelo compositor

### Requirement: Resultados parciais navegáveis durante a investigação

O chat SHALL atualizar o progresso a partir de eventos observados e permitir consultar resultados por critério, diferenças e fontes durante a execução. O usuário SHALL conseguir identificar resultados parciais, itens ainda desconhecidos e a ação que cabe à pessoa ou ao agente.

#### Scenario: Chega uma terceira fonte
- **WHEN** duas de três fontes conhecidas foram consultadas e a terceira termina de carregar
- **THEN** a contagem avança uma vez, o novo resultado aparece e a seleção e a aba de detalhes permanecem vinculadas aos mesmos itens
- **AND** antes da terceira leitura o usuário já pode abrir a evidência de um resultado ou orientar a investigação

#### Scenario: O número total de fontes é desconhecido
- **WHEN** a investigação descobre novas fontes dinamicamente
- **THEN** o painel apresenta as leituras concluídas e a etapa atual, reservando frações e percentuais para totais conhecidos
- **AND** cada dado exibido na comparação mantém a fonte correspondente ou a indicação de informação indisponível

### Requirement: Evidência multimídia com origem e alternativa legível

O chat SHALL exibir imagens, áudio e vídeo associados a uma fonte observada e acessível no escopo da conversa. Cada item SHALL identificar a origem e oferecer uma descrição textual. O usuário controla a reprodução e o acesso à fonte.

#### Scenario: Inspeção de imagem, áudio ou vídeo
- **WHEN** a fonte disponibiliza uma imagem do horário, uma amostra de áudio ou um vídeo demonstrativo
- **THEN** o painel apresenta a mídia correspondente com sua origem, descrição e controles de reprodução aplicáveis acessíveis por teclado
- **AND** áudio e vídeo aguardam a iniciativa do usuário para reproduzir

#### Scenario: Referência indisponível ou fora do escopo
- **WHEN** uma mídia falha ao carregar, perde acesso ou referencia outro perfil, conversa ou recurso privado sem autorização
- **THEN** o painel conserva a explicação textual e os demais resultados, e impede a exposição ou nova busca de dados fora do escopo

### Requirement: Scenario-independent composition inside chat

The agent SHALL be able to compose supported controls and layouts in conversation, questions and source results, choose tab labels and count, and place an observed media item independently of its source card.

#### Scenario: The agent organizes a reply

- **WHEN** a valid composition contains an arbitrary set of named tabs
- **THEN** the client renders the supplied labels and keyboard navigation follows the actual tab order

#### Scenario: The agent presents public audio

- **WHEN** a composition references an authorized observed audio item
- **THEN** the client can render its player directly at that point in the layout

#### Scenario: A composition fails validation

- **WHEN** a response includes an invalid layout or an unknown media handle
- **THEN** its public text or observed source list remains available
