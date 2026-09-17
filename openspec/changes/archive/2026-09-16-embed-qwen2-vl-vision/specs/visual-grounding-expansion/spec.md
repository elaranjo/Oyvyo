## ADDED Requirements

### Requirement: Scout Visual Embutido para Grounding de Elementos
O sistema SHALL disponibilizar uma ferramenta de inspeção visual baseada no modelo multimodal embutido (Qwen2-VL-2B) capaz de inspecionar a captura do viewport ativo e detectar caixas delimitadoras (bounding boxes), elementos interativos ou textos de tela para orientar o modelo de raciocínio principal.

#### Scenario: Detecção de elemento por consulta semântica
- **WHEN** o agente de raciocínio solicita a localização de um elemento visual na tela (ex.: ícone de menu ou botão estilizado)
- **THEN** o scout visual processa a imagem do viewport e retorna coordenadas de bounding box e descrição do alvo para resolução do clique

#### Scenario: Fallback para DOM quando o modelo visual não estiver instalado
- **WHEN** o modelo de visão embutido ainda não foi baixado ou está desabilitado
- **THEN** o runtime utiliza extração puramente semântica de acessibilidade/DOM sem quebrar a execução do agente

## MODIFIED Requirements

### Requirement: Grounding de texto visual para alvos acionáveis
O sistema SHALL cruzar texto, regiões e bounding boxes detectados visualmente (via scout visual embutido ou Vision API) com alvos acionáveis atuais antes de transformar uma compreensão visual em comando de clique ou digitação.

#### Scenario: Texto visual dentro de controle clicável
- **WHEN** a visão detecta o texto "Start a post" dentro ou sobreposto a um controle acionável
- **THEN** o alvo acionável recebe essa evidência visual e pode ser selecionado para grounding da ação

#### Scenario: Coordenadas visuais fornecidas pelo scout
- **WHEN** o scout visual embutido identifica a caixa delimitadora de um elemento visual não rotulado no DOM
- **THEN** o sistema aterra o clique nas coordenadas reais calculadas a partir da caixa delimitadora

#### Scenario: Texto visual sem alvo acionável correspondente
- **WHEN** a visão detecta texto relevante mas não encontra alvo acionável compatível na observação atual
- **THEN** o sistema não executa clique direto sem validação adicional e solicita marcador, nova observação ou estratégia alternativa

#### Scenario: Múltiplos candidatos compatíveis
- **WHEN** mais de um alvo acionável corresponde ao texto ou região visual desejada
- **THEN** o sistema preserva a ambiguidade e usa marcadores, proximidade, hierarquia visual ou nova decisão do modelo para escolher
