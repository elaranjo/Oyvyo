## Why

Downloads iniciados por páginas não possuem acompanhamento, controle ou histórico na aplicação. Sem esse fluxo, tarefas comuns terminam sem feedback e o usuário não consegue pausar, cancelar, localizar ou revisar arquivos.

## What Changes

- Integrar `session.will-download` e representar cada download com identidade e estado estáveis.
- Exibir progresso, velocidade, tamanho, destino, conclusão e falha em painel/shelf acessível.
- Permitir pausar, retomar, cancelar, repetir, remover do histórico e abrir arquivo ou pasta.
- Definir política de destino, colisão de nomes, confirmação opcional e persistência de histórico.
- Consumir `ProfileContext`, store namespaced e preferências de pasta/perguntar-destino fornecidos por `add-browser-profiles-default-settings`, sem criar schema de settings paralelo.
- Tratar downloads perigosos, URLs inseguras, arquivos ausentes e encerramento da aplicação sem falsos sucessos.
- Em contexto privado, manter o arquivo escolhido/concluído no disco, nunca persistir metadados ou histórico, e confirmar cancelamento ou manutenção de um host privado transitório quando houver downloads ativos ao fechar a última janela.
- Expor somente operações validadas pelo preload/IPC, sem entregar caminhos arbitrários ao renderer.

## Capabilities

### New Capabilities

- `download-management`: ciclo de vida, segurança, persistência e UI de downloads web.

### Modified Capabilities

- Nenhuma.

## Impact

Afeta a sessão Electron, módulos do main process, preload/IPC e toolbar/painel. Depende de `add-browser-profiles-default-settings` para `ProfileContext`, factory de stores e preferências validadas de downloads, e de `add-site-permissions-privacy-controls` para o ciclo de vida do contexto privado. Exige testes de estado, isolamento/leak de perfil e privado, arquivos temporários e APIs do sistema.
