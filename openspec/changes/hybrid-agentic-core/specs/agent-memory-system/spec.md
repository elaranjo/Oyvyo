## Purpose

Gerencia a retenção, indexação e recuperação hierárquica de contexto do agente em quatro camadas (PageContext incremental, memória de trabalho L1, sessão L2 e semântica L3) para evitar chamadas redundantes e otimizar latência.

## ADDED Requirements

### Requirement: PageContext incremental por aba
O sistema SHALL manter um `PageContext` em memória para cada aba aberta, contendo o snapshot estruturado da árvore semântica, lista de elementos acionáveis e metadados de formulário, atualizando apenas os nós afetados por mutações de DOM observadas.

#### Scenario: Atualização incremental após mutação
- **WHEN** uma mutação de DOM ocorre na aba ativa sem recarregamento completo da página
- **THEN** o sistema atualiza apenas a subárvore alterada do `PageContext`, preservando o restante da hierarquia e os identificadores estáveis

#### Scenario: Limpeza de contexto no fechamento da aba
- **WHEN** uma aba do navegador é fechada ou reciclada
- **THEN** o `PageContext` associado é liberado da memória volátil imediatamente

### Requirement: Memória de trabalho volátil L1
O sistema SHALL manter uma camada L1 de memória volátil para a tarefa em andamento contendo o objetivo atual, histórico recente de passos, plano de ação e variáveis efêmeras da execução.

#### Scenario: Isolamento entre tarefas
- **WHEN** o usuário inicia uma nova tarefa ou cancela a tarefa ativa
- **THEN** a memória de trabalho L1 é limpa ou arquivada, impedindo contaminação de contexto entre comandos não relacionados

### Requirement: Memória de sessão persistente L2
O sistema SHALL persistir em banco SQLite local os checkpoints de navegação, decisões tomadas, sumários de páginas visitadas e evidências de ações concluídas na sessão.

#### Scenario: Recuperação após interrupção
- **WHEN** o agente recupera o estado de uma tarefa pausada ou restabelece conexão após reinício do processo
- **THEN** o histórico e os checkpoints da tarefa são reconstituídos a partir da camada L2 sem perda do progresso anterior

### Requirement: Memória semântica de longo prazo L3
O sistema SHALL consultar e persistir na camada L3 (banco vetorial) apenas preferências duradouras do usuário, conhecimento acumulado sobre domínios e padrões de resolução de tarefas, sem utilizá-la como repositório de interações efêmeras.

#### Scenario: Consulta semântica contextual
- **WHEN** uma tarefa requer conhecimento prévio sobre hábitos do usuário ou estrutura recorrente de um domínio
- **THEN** o agente consulta a camada L3 usando busca por similaridade semântica para enriquecer o prompt inicial
