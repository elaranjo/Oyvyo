## Purpose

Garante que a chrome e os fluxos centrais do navegador sejam compreensíveis e operáveis por teclado, leitores de tela e preferências assistivas.

## ADDED Requirements

### Requirement: Semântica e nomes acessíveis
Controles, tabs, menus, listas, dialogs, inputs e estados da chrome SHALL expor papel, nome, valor, seleção, expansão e indisponibilidade coerentes por APIs de acessibilidade.

#### Scenario: Inspecionar a tabstrip
- **WHEN** uma tecnologia assistiva percorre as abas
- **THEN** a tabstrip é identificada como conjunto de tabs, cada aba expõe seu nome e estado selecionado, e seu botão de fechar possui nome específico

#### Scenario: Controle somente com ícone
- **WHEN** um controle visual não possui texto visível
- **THEN** ele expõe um nome acessível que descreve sua ação e não apenas o nome do ícone

### Requirement: Operação completa por teclado
Toda ação essencial da chrome SHALL ser alcançável e operável sem dispositivo apontador, incluindo reordenar abas/favoritos e redimensionar o painel do agente.

#### Scenario: Navegar por tabs
- **WHEN** o foco está na tabstrip e o usuário utiliza as teclas direcionais
- **THEN** o foco se move entre tabs conforme o padrão de widget sem adicionar todas as tabs à ordem global de tabulação

#### Scenario: Reordenar item
- **WHEN** o usuário inicia reordenação por teclado e move uma aba ou favorito
- **THEN** a nova posição é aplicada, anunciada e pode ser cancelada antes da confirmação

#### Scenario: Redimensionar painel
- **WHEN** o separador do painel tem foco e o usuário usa as teclas de ajuste
- **THEN** a largura muda em incrementos previsíveis dentro dos limites e o novo valor é anunciado

### Requirement: Foco previsível e visível
O navegador SHALL manter indicador de foco perceptível, ordem lógica e restauração de foco após dialogs, menus, exclusões ou mudanças de layout.

#### Scenario: Fechar dialog
- **WHEN** o usuário fecha um dialog ou menu
- **THEN** o foco retorna ao controle que o abriu, se ele ainda existir, ou ao próximo alvo lógico

#### Scenario: Fechar aba focada
- **WHEN** a aba com foco é fechada
- **THEN** o foco se move para a aba selecionada resultante ou para o botão de nova aba quando não houver outra

### Requirement: Anúncios não intrusivos de estado
Mudanças assíncronas relevantes SHALL ser anunciadas de forma concisa sem mover o foco, enquanto atualizações frequentes ou decorativas MUST NOT inundar tecnologias assistivas.

#### Scenario: Download ou ação termina
- **WHEN** uma operação iniciada pelo usuário conclui ou falha
- **THEN** o resultado é anunciado uma vez com severidade apropriada sem interromper a posição atual

#### Scenario: Progresso frequente
- **WHEN** um indicador recebe múltiplas atualizações em curto intervalo
- **THEN** anúncios são agregados ou limitados e o valor final permanece consultável

### Requirement: Contraste e preferências assistivas
A chrome SHALL manter contraste verificável em estados normal, hover, foco, selecionado e desabilitado, e SHALL respeitar reduced motion, high contrast e escala de texto sem perder conteúdo ou operação.

#### Scenario: Movimento reduzido
- **WHEN** o sistema solicita redução de movimento
- **THEN** animações não essenciais são removidas ou reduzidas sem ocultar mudanças de estado

#### Scenario: Escala de texto elevada
- **WHEN** o usuário utiliza escala de fonte ampliada
- **THEN** rótulos e controles essenciais permanecem legíveis, operáveis e não são cortados sem alternativa acessível

### Requirement: Atalhos descobríveis e sem conflito destrutivo
Atalhos de teclado SHALL ser documentados em superfícies acessíveis e MUST NOT substituir entrada de texto ou atalhos de plataforma sem contexto e possibilidade de recuperação.

#### Scenario: Consultar atalho
- **WHEN** o usuário abre um menu ou ajuda de teclado
- **THEN** ações disponíveis apresentam seus atalhos atuais em formato acessível

#### Scenario: Digitar em campo
- **WHEN** o foco está em um campo editável
- **THEN** atalhos de caracteres sem modificador não acionam ações globais que alterem ou descartem o estado do navegador

### Requirement: Matriz versionada de superfícies
Cada superfície de navegador existente ou introduzida por changes anteriores SHALL possuir entrada em uma matriz versionada com owners, estados, viewport/input modes, checks semânticos/teclado/foco/anúncio/contraste e evidência reproduzível.

#### Scenario: Nova superfície é integrada
- **WHEN** uma change adiciona página, painel, menu, dialog, toolbar action ou estado assíncrono
- **THEN** a matriz exige casos correspondentes e CI falha se a superfície não estiver registrada ou não produzir evidência

#### Scenario: Reproduzir auditoria
- **WHEN** a mesma versão da matriz e fixtures roda no ambiente suportado
- **THEN** os checks e resultados esperados são identificáveis sem depender de julgamento informal do revisor

#### Scenario: Superfície anterior possui gap
- **WHEN** a auditoria encontra falha em feature já planejada
- **THEN** o gap é corrigido ou registrado como blocker explícito antes do rollout conjunto, sem ser omitido do relatório
