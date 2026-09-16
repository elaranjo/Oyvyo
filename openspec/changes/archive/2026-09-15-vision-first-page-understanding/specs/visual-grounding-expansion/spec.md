## ADDED Requirements

### Requirement: Observação visual sem marcadores
O sistema SHALL capturar e analisar uma screenshot limpa, sem overlays de Set-of-Marks, antes de inserir marcadores visuais na página.

#### Scenario: Primeira observação de uma página
- **WHEN** o agente precisa entender a página atual
- **THEN** a primeira análise visual recebe a tela sem marcadores que possam cobrir texto, botões ou regiões importantes

#### Scenario: Marcadores solicitados sob demanda
- **WHEN** a análise visual identifica o alvo provável mas não consegue aterrar uma ação com confiança suficiente
- **THEN** o sistema pode inserir marcadores e produzir uma nova observação para resolver a ação

### Requirement: Grounding de texto visual para alvos acionáveis
O sistema SHALL cruzar texto, regiões e bounding boxes detectados visualmente com alvos acionáveis atuais antes de transformar uma compreensão visual em comando de clique ou digitação.

#### Scenario: Texto visual dentro de controle clicável
- **WHEN** a visão detecta o texto "Start a post" dentro ou sobreposto a um controle acionável
- **THEN** o alvo acionável recebe essa evidência visual e pode ser selecionado para grounding da ação

#### Scenario: Texto visual sem alvo acionável correspondente
- **WHEN** a visão detecta texto relevante mas não encontra alvo acionável compatível na observação atual
- **THEN** o sistema não executa clique direto sem validação adicional e solicita marcador, nova observação ou estratégia alternativa

#### Scenario: Múltiplos candidatos compatíveis
- **WHEN** mais de um alvo acionável corresponde ao texto ou região visual desejada
- **THEN** o sistema preserva a ambiguidade e usa marcadores, proximidade, hierarquia visual ou nova decisão do modelo para escolher

