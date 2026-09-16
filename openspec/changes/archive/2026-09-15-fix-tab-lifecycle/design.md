## Context

Consulte `proposal.md` para a motivação. Atualmente `tabs.ts` mantém as abas em um `Map`, mas a janela usa `setBrowserView` para trocar a visualização sem registrar explicitamente cada view no `BrowserWindow`. O IPC também chama `switchToTab` mesmo quando `createTab` retorna uma string vazia e responde sucesso sem confirmar a operação. O projeto usa Electron 39, que fornece APIs de múltiplas views (`addBrowserView` e `setTopBrowserView`).

## Goals / Non-Goals

**Goals:**

- Tornar o ciclo de vida de uma tab uma transição consistente entre mapa, BrowserWindow e estado da UI.
- Garantir que cada `BrowserView` possa ser registrada, exibida, ocultada e destruída sem afetar as outras.
- Fazer criação via botão e `window.open` seguir o mesmo caminho de criação/seleção.
- Retornar resultados IPC honestos para alvos inválidos ou ausência de janela.
- Cobrir os fluxos no nível main/IPC com testes determinísticos.

**Non-Goals:**

- Alterar a política de segurança dos `BrowserView`s ou o comportamento de normalização de URLs.
- Implementar persistência de tabs após reiniciar o aplicativo.
- Alterar o layout visual da `TabBar` ou adicionar grupos de tabs.

## Decisions

1. **Usar o modelo de múltiplas BrowserViews do Electron.** Cada view será adicionada à janela uma vez durante a criação; a seleção usará `setTopBrowserView`, e o fechamento removerá a view antes de destruí-la. Isso preserva views anteriores e corresponde à API disponível no Electron 39.

   **Alternativa considerada:** continuar alternando com `setBrowserView`. Essa API representa um modelo legado de uma única view e não fornece um ciclo explícito de registro/remoção para múltiplas views, tornando o estado atual frágil.

2. **Centralizar a seleção em `switchToTab`.** Criação manual e `window.open` criarão a tab e chamarão a mesma função de seleção; o IPC não tentará selecionar um ID vazio. Assim, BrowserView visível, `activeTabId`, BrowserManager e bounds são atualizados por um único caminho.

3. **Validar resultados antes de anunciar sucesso.** `tab-create` só retorna sucesso com um ID presente no mapa; `tab-switch` exige uma tab existente; `tab-close` trata tab inválida como falha e, ao fechar a ativa, escolhe uma tab sobrevivente de forma determinística. Eventos `tabs-list` serão enviados depois da transição do estado.

4. **Manter a seleção explícita após fechamento.** Fechar uma tab ativa primeiro remove a view, escolhe a próxima tab sobrevivente e chama `switchToTab`; fechar uma tab em segundo plano não muda a seleção. Fechar a última tab deixa o estado vazio consistente e informa a UI.

5. **Testar a topologia e o contrato IPC com doubles do Electron.** Os testes devem verificar chamadas de adicionar/tornar-top/remover/fechar views, preservação das views anteriores, seleção após criação por link e respostas de erro. A cobertura existente de tabs será ampliada; não será introduzido um framework de UI apenas para estes fluxos.

## Risks / Trade-offs

- [Risk] `setTopBrowserView` pode não estar disponível em algum runtime Electron diferente do declarado. → Fixar a implementação ao Electron 39 do projeto e cobrir a API no mock; falhar claramente no typecheck se a versão mudar.
- [Risk] Uma view pode ser removida enquanto uma navegação assíncrona ainda está em andamento. → Remover listeners/recursos pelo caminho de fechamento existente e ignorar callbacks posteriores para tabs ausentes.
- [Risk] A escolha da tab substituta pode surpreender o usuário. → Usar ordem estável do `Map` e documentar/testar a política; manter a tab ativa quando o fechamento ocorrer em segundo plano.
- [Risk] Eventos de UI podem chegar duplicados durante criação. → Tratar o estado do main process como fonte de verdade e emitir uma única lista derivada do mapa após cada operação.

## Migration Plan

Não há migração de dados nem dependências novas. Implementar a troca das APIs de view, ajustar contratos IPC e testes, executar `npm test`, `npm run typecheck` e lint dos arquivos alterados. Rollback consiste em reverter o commit; não há formato persistido afetado.
