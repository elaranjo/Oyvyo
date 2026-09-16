## MODIFIED Requirements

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

## ADDED Requirements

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
