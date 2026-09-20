## Purpose

Garante que a `TabBar` da UI seja populada com o estado real de tabs do main process, em vez de renderizar vazia porque `tabs`/`activeTabId` nunca são conectados.

## Requirements

### Requirement: TabBar populada com tabs reais
A `TabBar` SHALL exibir as tabs reais gerenciadas pelo main process, refletindo criação, seleção e fechamento, sem perder tabs existentes durante essas operações.

#### Scenario: Tabs carregadas na inicialização
- **WHEN** a UI monta e há tabs ativas no main process
- **THEN** a `TabBar` exibe essas tabs com a tab ativa destacada

#### Scenario: Nova tab refletida
- **WHEN** uma nova tab é criada pela UI ou por um link que abre nova janela
- **THEN** a `TabBar` adiciona a nova tab, mantém as tabs anteriores e destaca a nova tab como ativa

#### Scenario: Tab fechada refletida
- **WHEN** uma tab é fechada
- **THEN** a `TabBar` remove somente essa tab e atualiza a seleção ativa para uma tab existente quando aplicável

### Requirement: Ações de tab funcionais na UI
`createTab`/`switchTab`/`closeTab` SHALL ter efeito real quando acionados pela UI, e SHALL reportar falha quando o alvo ou a janela não estiver disponível.

#### Scenario: Nova tab criada pelo botão
- **WHEN** o usuário clica no botão de nova tab
- **THEN** uma nova tab é criada, registrada, exibida na `TabBar` e selecionada

#### Scenario: Troca de tab pela UI
- **WHEN** o usuário clica numa tab existente na `TabBar`
- **THEN** o main process exibe essa tab sem destruir ou remover as demais, e a UI reflete a nova seleção

#### Scenario: Fechamento de tab pela UI
- **WHEN** o usuário clica no botão de fechar de uma tab
- **THEN** essa tab é descartada, deixa de ser exibida e outra tab válida é selecionada se ainda houver tabs

#### Scenario: Operação com alvo inválido
- **WHEN** uma operação de criação, troca ou fechamento não consegue resolver uma janela ou tab válida
- **THEN** o IPC retorna `success: false` e o estado das tabs permanece consistente

### Requirement: Sincronização imediata de estado com o BrowserManager
O módulo de tabs (`src/main/tabs.ts`) SHALL notificar explicitamente o `BrowserManager` sempre que uma aba for criada, selecionada ou fechada, fornecendo o identificador e webContents correspondentes.

#### Scenario: Notificação na troca de aba
- **WHEN** a função `switchToTab(tabId)` é invocada
- **THEN** o `BrowserManager` recebe o evento de troca e atualiza seu target CDP antes de concluir a transição da interface

### Requirement: URL input reflects the active page
The browser URL input SHALL expose the active tab's committed navigation snapshot, including its final URL, back/forward availability, loading state, origin security state, and main-frame error state, while preserving uncommitted text that the user is actively editing.

#### Scenario: Main-frame navigation updates the URL input
- **WHEN** the active page completes a main-frame navigation, including a redirect
- **THEN** the URL input displays the final page URL and the controls reflect the resulting navigation history

#### Scenario: In-page navigation updates the URL input
- **WHEN** the active page changes its URL through in-page navigation such as a hash or history API update
- **THEN** the URL input displays the new page URL

#### Scenario: Switching tabs updates the URL input
- **WHEN** the user selects a different tab
- **THEN** the URL input and navigation controls display the selected tab's current navigation snapshot

#### Scenario: History navigation updates the URL input
- **WHEN** the user navigates backward or forward in the active tab's history
- **THEN** the URL input displays the resulting page URL after navigation completes

#### Scenario: User editing is not overwritten before navigation
- **WHEN** the user is typing or editing a URL before submitting navigation and only title, favicon, loading progress, or other non-navigation metadata changes
- **THEN** the URL input retains the user's in-progress text

#### Scenario: External navigation supersedes editing
- **WHEN** the active tab starts a main-frame navigation that was not initiated by confirming the current omnibox edit
- **THEN** the edit is ended and the URL input follows the active tab's committed navigation state

#### Scenario: Failed main-frame navigation is published
- **WHEN** the active tab's main-frame navigation fails
- **THEN** its snapshot exposes the attempted URL, a non-loading state, and the error category without reporting a successful commit

### Requirement: Links que abrem nova tab preservam a navegação
Quando uma página solicita uma nova janela ou tab, o navegador SHALL criar uma tab independente, selecioná-la e preservar a capacidade de retornar e alternar para todas as tabs anteriores.

#### Scenario: Link com target blank
- **WHEN** o usuário ativa um link que solicita uma nova janela
- **THEN** uma nova tab é criada com a URL solicitada e exibida como a tab ativa

#### Scenario: Alternância após abertura por link
- **WHEN** uma nova tab foi aberta por link e o usuário seleciona uma tab anterior
- **THEN** a tab anterior volta a ser exibida e a nova tab permanece disponível na `TabBar`

#### Scenario: Navegação independente entre tabs
- **WHEN** o usuário alterna entre tabs com páginas diferentes
- **THEN** cada tab exibe seu próprio `BrowserView` e mantém seu histórico/URL independentemente das demais

### Requirement: Indicador visual de carregamento de abas e páginas
O gerenciador de abas e a interface do navegador SHALL monitorar os eventos de início, término e falha de carregamento de cada aba e fornecer retorno visual imediato na aba ativa e nos controles de navegação.

#### Scenario: Início de carregamento exibe estado ativo
- **WHEN** a página de uma aba inicia carregamento (`did-start-loading`)
- **THEN** a aba exibe um indicador visual de carregamento e o botão de recarregar pode ser alternado ou exibir animação indicando atividade

#### Scenario: Fim de carregamento restaura estado normal
- **WHEN** o carregamento da aba finaliza (`did-stop-loading` ou `did-fail-load`)
- **THEN** o indicador visual de carregamento é desativado e o botão de recarregar volta ao estado estático padrão

### Requirement: Estado de abas serializável
O estado público de abas SHALL fornecer uma representação versionável por `ProfileContext` de cada janela, ordem de abas, aba ativa e destinos restauráveis, sem incluir objetos de runtime, conteúdo de páginas, credenciais ou abas de outro perfil.

#### Scenario: Snapshot solicitado
- **WHEN** o sistema de sessão solicita o estado atual
- **THEN** recebe uma representação consistente das janelas e abas na ordem apresentada ao usuário

#### Scenario: URL contém credenciais
- **WHEN** uma aba navega para URL com informação de usuário embutida
- **THEN** a representação persistível remove as credenciais antes de ser entregue ao armazenamento

#### Scenario: Snapshot de um perfil
- **WHEN** o serviço solicita estado para um `ProfileContext`
- **THEN** a representação contém somente janelas e abas pertencentes àquele perfil

### Requirement: Restauração coordenada de abas
O gerenciador de abas SHALL recriar o estado válido de uma sessão preservando ordem e seleção, e SHALL publicar estados intermediários consistentes durante a restauração.

#### Scenario: Restaurar múltiplas abas
- **WHEN** uma janela é recriada a partir de snapshot válido
- **THEN** suas abas aparecem na ordem salva e a aba ativa salva é selecionada quando válida
 
#### Scenario: Destino não restaurável
- **WHEN** uma aba salva possui destino inválido ou proibido
- **THEN** essa aba é substituída por destino seguro ou omitida sem impedir a restauração das demais

### Requirement: Reabertura persistente de abas fechadas
O fechamento de uma aba comum SHALL produzir uma entrada sanitizada para reabertura, e reabrir SHALL restaurar o destino em uma nova aba funcional sem ressuscitar contexto privado.

#### Scenario: Aba comum fechada
- **WHEN** o usuário fecha uma aba HTTP ou HTTPS fora de modo privado
- **THEN** uma entrada sanitizada é adicionada à lista de fechadas recentemente

#### Scenario: Aba privada fechada
- **WHEN** o usuário fecha uma aba pertencente a contexto privado
- **THEN** nenhuma entrada persistente é criada

### Requirement: Destino padrão de nova aba configurável pelo navegador
O gerenciador de abas SHALL usar a página interna de nova aba para criações sem URL explícita e SHALL preservar destinos explícitos usados por links, restauração de sessão e reabertura de aba fechada.

#### Scenario: Criação sem destino
- **WHEN** uma aba é criada sem URL explícita
- **THEN** seu destino inicial é a página interna de nova aba

#### Scenario: Criação por link
- **WHEN** uma página solicita uma nova aba para uma URL explícita
- **THEN** o gerenciador abre a URL solicitada sem passar pela página de nova aba

#### Scenario: Restauração de sessão
- **WHEN** uma aba persistida é restaurada com URL válida
- **THEN** o gerenciador restaura essa URL em vez de substituí-la pela página de nova aba

#### Scenario: URL interna no estado de aba
- **WHEN** a aba exibe a página interna de nova aba
- **THEN** seu título, URL apresentada e estado de segurança identificam corretamente o contexto interno

