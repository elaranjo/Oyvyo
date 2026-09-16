# ephemeral-element-grounding Specification

## Purpose
Garante que decisões de interação usem referências válidas apenas para a observação que as produziu, evitando ações em elementos errados quando a página muda ou regenera seus seletores.

## Requirements

### Requirement: Referência efêmera de elemento
Cada elemento oferecido para interação SHALL possuir uma referência vinculada à geração da observação, à posição observada e às evidências do elemento, sem depender de id, class ou name persistente.

#### Scenario: Identificadores regenerados
- **WHEN** a página altera id, class ou name após um carregamento
- **THEN** a nova observação produz novas referências e não tenta reutilizar os seletores anteriores

#### Scenario: Mesmo elemento com seletor diferente
- **WHEN** o mesmo controle permanece na mesma região mas seus atributos mudam
- **THEN** ele é reidentificado somente após nova observação e validação das evidências atuais

### Requirement: Validação antes da ação
O executor SHALL validar a geração da observação, existência, visibilidade, posição e compatibilidade semântica da referência antes de executar uma ação.

#### Scenario: Referência obsoleta
- **WHEN** o modelo envia uma referência produzida antes de navegação, scroll relevante ou mutação estrutural
- **THEN** a ação é rejeitada como obsoleta e o runtime solicita nova observação

#### Scenario: Referência válida
- **WHEN** a referência pertence à observação atual e continua compatível
- **THEN** a ação é executada no elemento correspondente à observação

#### Scenario: Elemento desaparecido
- **WHEN** o elemento não pode mais ser resolvido ou está desabilitado
- **THEN** nenhuma ação substituta é executada e o erro inclui a causa observável

### Requirement: Regrounding após mudança
Após uma ação que possa alterar DOM, layout, navegação ou estado de componente, o sistema SHALL invalidar ou atualizar as referências afetadas antes da próxima decisão do modelo.

#### Scenario: Menu aberto sem mudança de URL
- **WHEN** um clique abre um menu ou painel na mesma URL
- **THEN** a próxima decisão recebe uma nova observação com os elementos e estados recém-disponíveis

#### Scenario: Navegação completa
- **WHEN** uma ação navega para outro documento
- **THEN** todas as referências anteriores são invalidadas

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
