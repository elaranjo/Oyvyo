## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Risco pelo efeito e contexto
A classificação SHALL considerar finalidade, efeito previsto, formulário/destino, dados envolvidos e autorização da tarefa, além dos rótulos observados. Um rótulo genérico, tecla Enter, navegação ou clique não SHALL ser classificado como reversível apenas pela primitiva. Dados da página SHALL NOT reduzir unilateralmente o risco. A política deny → allow → ask SHALL preservar recusas e a necessidade de aprovação não coberta pela autorização vigente.

#### Scenario: Confirmação genérica de operação sensível
- **WHEN** “Confirmar” ou Enter pode concluir compra, exclusão, transferência ou envio sensível
- **THEN** a política classifica a consequência e exige autorização compatível antes do despacho, mesmo sem palavra-chave sensível no controle

#### Scenario: Busca comum
- **WHEN** a observação e o objetivo sustentam uma busca sem consequência sensível
- **THEN** a política pode permitir a ação correspondente sem classificar “Passagens” como senha por substring

#### Scenario: Busca pública solicitada a partir da nova aba
- **WHEN** o usuário solicita busca, abertura ou navegação pública a partir de `oyvyo://newtab/` e o destino é HTTP(S) válido sem dados protegidos
- **THEN** o primeiro salto não exige um segundo prompt de autorização; recusas de esquema inválido, credenciais, marcador privado e finalidade sensível continuam valendo

#### Scenario: Navegar a partir de um site já aberto
- **WHEN** o usuário pede uma navegação ou pesquisa pública e o agente propõe visitar um destino HTTP(S) de outra origem
- **THEN** a troca de origem, por si só, não exige aprovação. Regras explícitas do usuário e controles para transferência de dados protegidos continuam aplicáveis.

#### Scenario: Começar uma busca externa a partir de uma página dinâmica
- **WHEN** a pesquisa ou visita pública solicitada independe da página de partida e apenas o conteúdo dessa página muda durante o planejamento
- **THEN** o agente pode navegar diretamente na aba vinculada, independentemente do buscador, domínio ou rota. A execução revalida o documento, a URL, o escopo da tarefa e a navegação proposta antes do despacho.

#### Scenario: Escolher um link pela posição
- **WHEN** o usuário pede o terceiro resultado e a lista muda antes de abrir o link
- **THEN** o agente reobserva a lista para identificar o terceiro resultado atual. A aprovação de navegação não dispensa a identificação do alvo.

#### Scenario: Abrir fonte de uma busca solicitada
- **WHEN** o usuário pede para pesquisar e abrir um resultado/fonte, o agente ativa um link público observado nos resultados e o destino não contém dados protegidos
- **THEN** a navegação do link não exige um prompt redundante; regras explícitas de negação e controles de esquema, credenciais, dados privados e formulários sensíveis continuam valendo

#### Scenario: Pesquisar assunto sensível sem executar ação sensível
- **WHEN** o pedido é pesquisar, ler ou resumir um assunto que menciona compra, exclusão, envio ou pagamento
- **THEN** essas palavras no texto do pedido ou no raciocínio do modelo, isoladamente, não elevam a navegação/leitura a ação sensível; o risco considera o alvo e o efeito observado, e uma instrução explícita para executar a operação continua exigindo autorização compatível
