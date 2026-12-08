## ADDED Requirements

### Requirement: Reabrir a última aba fechada pelo teclado

Em uma janela comum, o Oyvyo SHALL tratar `Cmd+Shift+T` no macOS e `Ctrl+Shift+T` no Windows e Linux para reabrir em primeiro plano a aba elegível fechada mais recentemente naquela janela. O comando SHALL acessar os registros persistentes do perfil, inclusive depois de restaurar a janela, e consumir uma entrada por acionamento bem-sucedido.

#### Scenario: Atalho na página e na interface do navegador

- **WHEN** o usuário fecha as abas A e B em sequência, aciona o atalho com foco no conteúdo web e o aciona novamente com foco na barra de endereço
- **THEN** B reaparece ativa na primeira vez e A na segunda, ambas na janela que recebeu o comando
- **AND** manter as teclas pressionadas conta como um único acionamento

#### Scenario: Reabrir depois de restaurar uma janela secundária

- **WHEN** o usuário fecha uma aba em uma janela secundária, encerra o aplicativo, restaura a sessão e aciona o atalho nessa janela
- **THEN** a aba reaparece uma única vez com seu destino salvo e sai da lista de fechadas recentemente
- **AND** as abas que estavam abertas no encerramento continuam em suas janelas e não entram na fila de reabertura por causa do encerramento

#### Scenario: Nenhuma aba elegível

- **WHEN** a janela não tem entradas elegíveis, mesmo que outra janela ou perfil possua abas fechadas ou que os dados relacionados tenham sido limpos
- **THEN** o atalho mantém as abas e a seleção atuais e preserva os registros das outras janelas e perfis

#### Scenario: Reabrir uma página Nova aba

- **WHEN** o usuário fecha explicitamente uma página Nova aba de uma janela comum e aciona o atalho nessa janela
- **THEN** uma página Nova aba funcional reaparece ativa e o próximo acionamento alcança o registro anterior

#### Scenario: Falha ao recriar a aba

- **WHEN** a criação da aba falha e o usuário aciona o atalho novamente após a falha
- **THEN** a mesma entrada continua disponível e uma tentativa bem-sucedida abre apenas uma cópia

#### Scenario: Fechamento cancelado

- **WHEN** o usuário cancela o fechamento de uma aba e depois aciona o atalho
- **THEN** a aba que permaneceu aberta não ganha uma segunda cópia e a fila conserva a ordem anterior
