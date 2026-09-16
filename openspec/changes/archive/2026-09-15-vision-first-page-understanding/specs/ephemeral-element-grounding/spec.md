## ADDED Requirements

### Requirement: Grounding de ações derivadas de visão
Toda ação escolhida a partir de evidência visual SHALL ser aterrada contra a observação atual antes da execução, usando uma referência efêmera válida, um marcador atual ou coordenadas validadas por evidências do viewport.

#### Scenario: Alvo visual aterrado em marcador atual
- **WHEN** o sistema mapeia o alvo visual desejado para um marcador Set-of-Marks da observação atual
- **THEN** a ação usa esse marcador e rejeita qualquer marcador de observações anteriores

#### Scenario: Alvo visual aterrado em coordenada validada
- **WHEN** o sistema usa coordenadas em vez de marcador
- **THEN** a coordenada precisa corresponder a um alvo visível, não desabilitado e semanticamente compatível na observação atual

#### Scenario: Evidência visual obsoleta
- **WHEN** navegação, scroll relevante, mutação estrutural ou mudança de estado ocorre após a observação visual
- **THEN** a evidência visual anterior não pode ser usada para executar nova ação sem re-observação

### Requirement: Re-grounding por falha ou incerteza
O sistema SHALL re-observar e re-aterrar a ação quando a execução falhar, quando o alvo desaparecer, ou quando a confiança de grounding não atingir o limiar operacional.

#### Scenario: Clique falha
- **WHEN** um clique visualmente fundamentado não produz evidência de mudança esperada
- **THEN** o runtime solicita uma nova observação, preferencialmente com marcadores, antes de repetir ou escolher outra ação

#### Scenario: Confiança insuficiente
- **WHEN** o alvo visual é compreendido mas sua localização acionável é incerta
- **THEN** o sistema não inventa um clickId e deve pedir grounding adicional

