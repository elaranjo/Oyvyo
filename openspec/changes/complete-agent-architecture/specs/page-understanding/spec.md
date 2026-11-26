## MODIFIED Requirements

### Requirement: Fusão de evidências visuais e semânticas
O sistema SHALL combinar DOM, acessibilidade, layout e estado com proveniência e confiança. Evidência visual SHALL ser adicionada somente quando solicitada e vinculada à observação correspondente; conflito SHALL permanecer explícito sem promover inferência a fato.

#### Scenario: Evidências concordantes
- **WHEN** fontes atuais apontam para o mesmo controle
- **THEN** o snapshot preserva as fontes disponíveis e sua confiança sem exigir screenshot em toda rodada

#### Scenario: Evidências conflitantes
- **WHEN** fontes estruturadas e imagem divergem
- **THEN** o runtime registra o conflito e não usa coordenadas obsoletas ou confirmação presumida

#### Scenario: Controle semanticamente fraco
- **WHEN** um controle usa divs ou atributos opacos
- **THEN** o agente usa conteúdo/layout/estado atuais e solicita visão se a estrutura for insuficiente, sem exigir HTML semântico perfeito

## ADDED Requirements

### Requirement: Observação DOM-first integrada
A observação consumida pelo caminho real de chat SHALL unificar conteúdo, regiões, controles, estados, acessibilidade e layout do documento atual, vinculando perfil/aba/geração. Alvos SHALL ser efêmeros. Capturas antes/depois SHALL remover overlays, respeitar limites e declarar ausência ou inconsistência em vez de inventar comparações.

#### Scenario: Página estruturada suficiente
- **WHEN** a evidência DOM/CDP representa o alvo e o efeito
- **THEN** o planejamento e a verificação usam essa evidência sem carregar visão obrigatoriamente

#### Scenario: Canvas ou captura inconsistente
- **WHEN** a tarefa exige um alvo visual sem nó utilizável ou a página muda durante captura
- **THEN** visão é solicitada quando disponível, e qualquer associação inconsistente é descartada e reobservada

### Requirement: Contexto relevante e parcialidade explícita
Limites de contexto SHALL preservar objetivo, restrições, expectativa e resultados recentes, selecionar evidência pela tarefa e informar truncamento/virtualização/inacessibilidade. Informação ausente por limite SHALL NOT provar ausência do alvo; o agente SHALL poder solicitar a região ou trecho necessário sem usar scroll como leitura obrigatória do texto já renderizado.

#### Scenario: Informação fora do recorte inicial
- **WHEN** a informação relevante está fora do trecho inicialmente selecionado
- **THEN** o runtime permite consulta adicional ao documento/região e não conclui ausência apenas porque o trecho foi cortado

#### Scenario: Documento parcial
- **WHEN** conteúdo é virtualizado, cross-origin inacessível ou limitado
- **THEN** a observação declara a limitação e a avaliação preserva incerteza quando ela afeta a expectativa

## REMOVED Requirements

### Requirement: Entendimento visual como primeira evidência
**Reason**: vision-first foi abandonado por demora e erros frequentes; o caminho acordado é DOM/acessibilidade/CDP com visão sob demanda.
**Migration**: usar a observação DOM-first integrada e escalonar para visão quando a estrutura não representa o alvo ou estado.
