## Why

As três operações básicas de ciclo de vida das abas estão inconsistentes: o botão de nova aba não produz uma aba utilizável, links que abrem uma nova aba podem deixar a navegação entre as abas existentes indisponível, e o fechamento não remove corretamente uma aba quando há mais de uma. Isso compromete a navegação principal do navegador e precisa ser corrigido como um fluxo único de criação, registro, seleção e descarte de `BrowserView`s.

## What Changes

- Tornar a criação de abas pela UI observável e confiável, incluindo a seleção automática da nova aba.
- Garantir que links `target="_blank"` criem uma aba registrada e navegável sem perder o acesso às abas anteriores.
- Corrigir a troca entre quaisquer abas existentes após criação manual ou via link.
- Corrigir o fechamento de abas, incluindo a escolha determinística de uma aba substituta quando a aba ativa é fechada.
- Fazer o IPC retornar falha real quando uma operação de aba não puder ser executada, em vez de reportar sucesso com um ID inválido.
- Adicionar testes de regressão para criação, abertura via link, alternância, fechamento e estados vazios/ inválidos.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `openspec/specs/tab-management`: tornar criação, seleção e fechamento de abas funcionais e consistentes para ações da UI e links que abrem novas abas.

## Impact

- `src/main/tabs.ts`: registro, exibição, seleção e descarte dos `BrowserView`s; tratamento de `window.open`.
- `src/main/ipc.ts`: contratos de `tab-create`, `tab-switch` e `tab-close`, incluindo erros e IDs inválidos.
- `src/ui/NativeBrowserView.tsx` e `src/ui/TabBar.tsx`: ações dos controles e atualização do estado exibido.
- `src/preload.ts` e `src/global.d.ts`: tipos/retornos IPC caso o contrato de sucesso/erro seja refinado.
- `src/tests/main.test.ts` e possíveis testes de UI/IPC: cobertura de regressão.
- Nenhuma nova dependência externa é esperada.
