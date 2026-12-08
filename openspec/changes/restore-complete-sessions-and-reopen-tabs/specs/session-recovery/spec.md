## ADDED Requirements

### Requirement: Continuidade da sessão entre restaurações sucessivas

Quando a política de inicialização for `restore` ou o usuário aceitar a recuperação após interrupção, o Oyvyo SHALL recriar cada janela comum do perfil uma única vez, com suas abas na ordem salva e sua própria aba ativa. O próximo encerramento SHALL preservar a composição obtida, incorporando as alterações feitas desde a restauração.

#### Scenario: Primeira reabertura de um perfil com a configuração padrão

- **WHEN** o usuário cria um perfil comum, mantém a configuração inicial, abre uma aba comum ao lado de uma aba fixada e fecha a janela com a aba comum selecionada
- **THEN** a próxima abertura SHALL restaurar as duas abas e selecionar a aba comum
- **AND** perfis com uma política de inicialização já salva continuam seguindo essa preferência

#### Scenario: Dois reinícios com mudanças entre eles

- **WHEN** o usuário encerra o aplicativo com três janelas do mesmo perfil, restaura a sessão, move uma aba entre janelas, fecha outra, troca a seleção e encerra e restaura novamente
- **THEN** cada restauração reproduz exatamente as janelas, a sequência de destinos e a seleção existentes antes do respectivo encerramento
- **AND** duas abas com a mesma URL continuam sendo duas abas e a aba fechada pelo usuário fica fora da sessão aberta

#### Scenario: Janela composta apenas por páginas Nova aba

- **WHEN** uma janela contém duas páginas Nova aba com a segunda ativa e outra janela contém uma página web e uma Nova aba
- **THEN** ambas reaparecem com as mesmas quantidades, posições e seleções, inclusive após novo reinício imediato

#### Scenario: Interrupção durante a recuperação

- **WHEN** o processo termina depois de exibir a primeira de várias janelas salvas e o usuário aceita recuperar a sessão no próximo início
- **THEN** o Oyvyo recupera a última composição completa confirmada, incluindo as janelas que ainda não tinham sido exibidas

#### Scenario: Destino sem representação segura

- **WHEN** uma aba comum aberta contém um destino transitório que não pode ser persistido com segurança
- **THEN** uma página Nova aba ocupa sua posição na janela restaurada, mantendo a seleção quando aplicável e omitindo o destino sensível

#### Scenario: Isolamento do perfil restaurado

- **WHEN** o navegador encerra com janelas de dois perfis e uma janela privada e o usuário restaura um dos perfis
- **THEN** a sessão desse perfil contém apenas suas janelas comuns, e os dados privados ficam fora dos registros em disco
