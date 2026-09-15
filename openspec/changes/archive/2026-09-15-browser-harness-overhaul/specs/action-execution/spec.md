## ADDED Requirements

### Requirement: Vocabulário expandido de ações do navegador
O `ActionAgent` SHALL suportar primitivas de interação adicionais: `hover` (disparar eventos de mouseenter/mouseover para revelar submenus), `selectOption` (selecionar valores em elementos `<select>`), `pressKey` com suporte a modificadores (Shift, Ctrl, Alt, Meta, Tab, Escape) e `dragAndDrop`.

#### Scenario: Interação com menus que abrem ao passar o cursor
- **WHEN** o agente emite um comando de `hover` em um item de menu marcado
- **THEN** o cursor é movido para o elemento e os eventos de mouse correspondentes são despachados sem clique, revelando o menu suspenso

#### Scenario: Seleção em dropdown nativo
- **WHEN** o agente emite o comando `selectOption` informando o ID do elemento e o valor
- **THEN** o valor é aplicado no elemento `<select>` e os eventos `change` e `input` são despachados

### Requirement: Verificação pós-ação baseada em mutação do DOM
O método `verifyCommand` SHALL verificar o efeito real de ações que não alteram a URL da página, inspecionando alterações em atributos de acessibilidade (ex.: `aria-expanded`, `aria-selected`), surgimento/remoção de nós no DOM ou alteração de texto visível.

#### Scenario: Verificação de clique em botão toggle ou modal
- **WHEN** um comando `clickId` é executado em um botão que abre um modal ou expande um accordion
- **THEN** a verificação reporta `passed` somente se houve mutação mensurável no DOM ou no estado visual do elemento/seus descendentes

## REMOVED Requirements

### Requirement: Classe secundária BrowserAgent
**Reason**: `BrowserAgent` duplicava a orquestração do `ActionAgent` e não possuía nenhum caller em produção no Electron.
**Migration**: Todas as automações e chamadas de navegador utilizam diretamente o pipeline consolidado do `ActionAgent` e `ActionQueue`.
