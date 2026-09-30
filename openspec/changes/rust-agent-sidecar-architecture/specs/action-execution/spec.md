## MODIFIED Requirements

### Requirement: Estratégia de clique única
O sistema SHALL usar targeting primário via DOM/CDP, com IDs ligados à geração da observação e coordenadas calculadas a partir do layout atual do Chromium; IDs SHALL ser renovados após mutações relevantes, scroll ou navegação e somente IDs da observação ativa poderão ser executados. A localização por ShowUI SHALL ser usada estritamente como fallback para alvos sem representação utilizável no DOM/CDP. O sidecar SHALL validar e autorizar cada ação antes de enviá-la ao adaptador Electron.

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação é executada para um elemento representado no DOM ou na árvore de acessibilidade
- **THEN** o comando referencia o alvo da observação atual e usa as coordenadas de layout fornecidas pelo Chromium, sem inferência visual no caminho primário

#### Scenario: ID visual renovado
- **WHEN** navegação, scroll ou mutação relevante gera nova observação
- **THEN** o runtime associa novos IDs à nova geração e invalida os IDs da observação anterior

#### Scenario: ID visual obsoleto
- **WHEN** uma ação referencia um ID anterior à observação ativa
- **THEN** o lado Rust rejeita a ação e solicita uma observação atualizada antes de qualquer despacho

#### Scenario: ID obsoleto
- **WHEN** um clique referencia um ID anterior à nova observação
- **THEN** o comando é rejeitado e uma nova observação é solicitada

#### Scenario: Alvo fora do DOM
- **WHEN** o alvo solicitado não possui representação utilizável no DOM/CDP, como conteúdo desenhado em canvas
- **THEN** o sidecar pode solicitar uma única análise ShowUI sob demanda e usar as coordenadas retornadas somente após validar viewport e geração do screenshot

#### Scenario: Navegação de SPA executada uma única vez
- **WHEN** uma ação escolhe link, `[role=tab]` ou `menuitem` que controla navegação/estado de uma SPA
- **THEN** Electron dispara uma única ação CDP efetiva, não combina clique físico com `node.click()` sintético redundante, e o sidecar verifica a mudança de rota/DOM antes de decidir o próximo passo

#### Scenario: Ação negada não entra em loop
- **WHEN** a política nega uma ação ou a ação não produz a mutação esperada
- **THEN** o resultado `denied`, `failed` ou `inconclusive` é devolvido ao loop com motivo e evidência, e o agente não repete o mesmo plano sem reobservar e replanejar
