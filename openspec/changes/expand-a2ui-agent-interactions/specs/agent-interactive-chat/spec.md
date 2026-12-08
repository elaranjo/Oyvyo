## ADDED Requirements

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
