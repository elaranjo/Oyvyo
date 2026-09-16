## ADDED Requirements

### Requirement: Loop com observação vision-first
O runtime SHALL montar cada rodada de decisão a partir de uma observação vision-first que descreve a tela visível antes de disponibilizar marcadores como mecanismo principal de ação.

#### Scenario: Decisão inicial em página visualmente clara
- **WHEN** a tarefa do usuário pode ser resolvida por um controle visível identificado com alta confiança
- **THEN** o modelo recebe esse controle como alvo provável com evidências visuais e semânticas antes de considerar marcadores

#### Scenario: Marcadores não são fonte primária de compreensão
- **WHEN** marcadores Set-of-Marks são gerados
- **THEN** o runtime os apresenta como grounding de ação, não como a descrição principal do que a página significa

#### Scenario: Nova rodada após mudança de estado
- **WHEN** uma ação muda a tela sem mudar a URL
- **THEN** a rodada seguinte começa com nova observação visual e invalida grounding anterior incompatível

### Requirement: Uso adaptativo de marcadores
O runtime SHALL gerar ou enfatizar marcadores quando houver ambiguidade, baixa confiança, necessidade de clique preciso, falha de ação, ou ausência de provider com visão suficiente.

#### Scenario: Alvo visual ambíguo
- **WHEN** a visão identifica múltiplos candidatos plausíveis para o pedido do usuário
- **THEN** o runtime usa marcadores e evidências adicionais para desambiguar antes de executar

#### Scenario: Ação recuperada após falha
- **WHEN** uma ação baseada em visão falha ou fica inconclusiva
- **THEN** o runtime re-observa a tela, gera grounding atualizado e instrui o modelo a escolher somente alvos da observação atual

#### Scenario: Provider sem visão
- **WHEN** o provider ativo não consegue analisar screenshot
- **THEN** o runtime usa o fluxo baseado em DOM, acessibilidade e marcadores como fallback explícito

