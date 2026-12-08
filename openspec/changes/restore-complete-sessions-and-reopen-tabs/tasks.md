## 1. Captura e identidade das janelas

- [x] 1.1 Consolidar a captura por perfil para autosave e encerramento. Em teste com três janelas, comparar janela a janela a ordem, as seleções e as abas com URLs repetidas, inclusive quando a janela principal original já fechou.
- [x] 1.2 Vincular cada janela salva à sua janela Electron e usar a identidade durável também nos fechamentos de abas. Testar IDs de execução diferentes após reinício, snapshots legados e registros antigos de associação ambígua.
- [x] 1.3 Aplicar a normalização de destinos de sessão na serialização e na persistência. Fazer o ciclo gravar/ler com duas Nova aba, uma web sanitizada e um destino transitório. Verificar posição, seleção, substituição segura e ausência de dados privados e visitas artificiais no histórico.

## 2. Restauração e encerramento

- [x] 2.1 Coordenar gravações por perfil e capturar o estado antes da desmontagem por quit. Testar escrita anterior atrasada, encerramento cancelado e fechamento da última janela pelos caminhos de plataforma, verificando a revisão final em disco.
- [x] 2.2 Proteger a revisão recuperável durante startup e reconstrução, recriar cada janela uma única vez e reativar a gravação após conclusão. Interromper a recuperação após a primeira janela e verificar que a próxima tentativa ainda encontra todas. Cobrir também descarte de recuperação, inicialização com Nova aba e páginas iniciais.
- [x] 2.3 Comparar duas restaurações consecutivas com alterações entre elas, incluindo mover e fechar abas, mudar seleção, preservar pin, grupo e mute e isolar outro perfil e uma janela privada. Verificar também um encerramento imediato da sessão recém-restaurada.

## 3. Reabertura pelo teclado

- [x] 3.1 Registrar uma vez cada fechamento explícito confirmado e integrar o comando de reabertura ao store persistente. Testar fechamento de Nova aba, fechamento cancelado, desmontagem por quit e limpeza dos dados relacionados.
- [x] 3.2 Ordenar fechamento, criação e consumo pelo ID da entrada. Testar fechamento seguido de reabertura imediata, duas pressões rápidas, erro de criação e falha de gravação após criação, verificando a quantidade de abas e as entradas restantes.
- [x] 3.3 Conectar shell, conteúdo e IPC de abas ao comando da janela, preservando o contrato público do IPC de sessão. Verificar os modificadores de cada plataforma, a autorrepetição, a fila vazia e a reabertura em janela secundária após reinício. Conferir que a seleção de outras janelas permanece intacta.

## 4. Aceitação no aplicativo empacotado

- [x] 4.1 Ampliar o cenário de `src/scripts/smoke_packaged_session_shutdown.cjs` com perfil descartável, três janelas e dois ciclos completos de saída e abertura. Registrar em cada ciclo as janelas visíveis, a ordem dos destinos e a aba ativa de cada uma, comparando com o estado imediatamente anterior à saída.
- [x] 4.2 No pacote, fechar duas abas pela interface e enviar o atalho ao controle com foco, primeiro na página e depois na barra de endereço. Repetir após reinício na janela secundária e verificar ordem, foco e criação única. Registrar plataforma e versão em cada execução, distinguindo evidência nativa de testes de despacho dos modificadores.
