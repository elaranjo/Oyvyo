## Why

Ao restaurar a sessão, o usuário precisa encontrar cada janela com as abas que deixou nela, inclusive depois de encerrar e reabrir o Oyvyo várias vezes. Hoje o serializador descarta a página Nova aba, e o atalho de reabertura depende de registros em memória que se perdem no reinício.

## What Changes

- Preservar por perfil todas as janelas comuns, a ordem das abas e a seleção de cada janela durante restaurações sucessivas, inclusive janelas que contêm apenas páginas Nova aba.
- Proteger a última sessão completa durante a recuperação e o encerramento, respeitando as políticas de inicialização e as exclusões de privacidade existentes.
- Fazer `Cmd+Shift+T` no macOS e `Ctrl+Shift+T` no Windows e Linux reabrirem a última aba fechada elegível da janela, inclusive após restaurá-la. Pressões sucessivas recuperam as abas da mais recente à mais antiga.
- Verificar o resultado no aplicativo empacotado, comparando a composição visível de cada janela e acionando o atalho com foco na página e na interface do navegador.

## Capabilities

### New Capabilities

### Modified Capabilities

- `session-recovery` passa a exigir continuidade entre ciclos completos de restauração, incluindo a página Nova aba.
- `tab-management` passa a especificar a reabertura pelo teclado e o consumo do registro persistente após sucesso.

## Impact

A mudança envolve a coordenação de janelas Electron, a serialização de sessões por perfil, a lista de itens fechados, o despacho de atalhos e os testes de reinício do Oyvyo. Os contratos existentes de perfis, inicialização, histórico e reabertura por IPC orientam a compatibilidade.
