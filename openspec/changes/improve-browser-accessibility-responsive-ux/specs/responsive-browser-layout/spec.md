## Purpose

Adapta a chrome, o conteúdo e o painel do agente a janelas estreitas, zoom elevado, touch e diferentes modalidades de entrada sem perder ações essenciais.

## ADDED Requirements

### Requirement: Toolbar adaptativa com overflow acessível
O navegador SHALL reorganizar ações conforme o espaço disponível, mantendo navegação e interrupção do agente diretamente acessíveis e movendo ações secundárias para um menu de overflow operável por teclado e touch.

#### Scenario: Janela estreita
- **WHEN** a largura disponível não comporta todas as ações da toolbar
- **THEN** ações secundárias migram para overflow sem sobreposição, enquanto voltar, omnibox e controle crítico do agente permanecem operáveis

#### Scenario: Janela volta a expandir
- **WHEN** há espaço suficiente novamente
- **THEN** ações retornam à apresentação expandida sem duplicação e com foco preservado quando possível

### Requirement: Painel do agente responsivo
Em larguras amplas o painel SHALL poder ocupar uma região redimensionável; em larguras estreitas SHALL abrir como overlay ou sheet que preserve contexto, forneça fechamento explícito e não torne a chrome inacessível.

#### Scenario: Abrir painel em viewport estreito
- **WHEN** o usuário abre o painel abaixo do breakpoint compacto
- **THEN** ele aparece como overlay com foco gerenciado, ação de fechar e conteúdo subjacente protegido de interação acidental

#### Scenario: Cruzar breakpoint com painel aberto
- **WHEN** a janela muda entre modos amplo e compacto
- **THEN** o painel migra de apresentação mantendo conversa, progresso, foco lógico e possibilidade de interrupção

### Requirement: Targets adequados a pointer e touch
Controles interativos SHALL possuir área acionável suficiente, espaçamento que reduza ativações acidentais e comportamento compatível com mouse, touch e stylus.

#### Scenario: Entrada touch detectada
- **WHEN** o usuário opera a chrome por toque
- **THEN** ações essenciais podem ser ativadas sem depender de hover ou precisão de mouse

### Requirement: Conteúdo utilizável em restrições combinadas
O navegador SHALL preservar acesso a título/URL, navegação, abas e ações críticas sob janela estreita e escala de texto elevada, permitindo scroll ou overflow controlado em vez de sobreposição ou corte silencioso.

#### Scenario: Janela estreita com fonte ampliada
- **WHEN** largura reduzida e escala de fonte elevada ocorrem simultaneamente
- **THEN** nenhum controle crítico fica encoberto ou inacessível e conteúdo secundário permanece alcançável por overflow

### Requirement: Layout estável durante transições
Mudanças de tamanho, breakpoint e abertura de painel SHALL atualizar os limites do conteúdo web sem deixar regiões invisíveis clicáveis, flashes persistentes ou deslocamentos incompatíveis com a chrome exibida.

#### Scenario: Redimensionamento contínuo
- **WHEN** o usuário redimensiona a janela atravessando um breakpoint
- **THEN** a viewport web e a chrome convergem para o layout correto sem receber cliques fora de seus limites visíveis
