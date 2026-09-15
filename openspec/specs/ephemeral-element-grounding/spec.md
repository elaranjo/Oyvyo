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
