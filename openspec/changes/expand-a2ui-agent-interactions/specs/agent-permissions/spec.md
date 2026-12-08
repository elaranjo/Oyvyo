## ADDED Requirements

### Requirement: Diferenças e destino visíveis no novo pedido de envio

O sistema SHALL apresentar os valores públicos anteriores e atuais que mudaram desde a última revisão, associar o resumo ao destino e à ação vigentes e manter os campos privados ocultos. Somente a decisão explícita no controle nativo do pedido atual SHALL liberar o despacho.

#### Scenario: Correção antes de aprovar
- **WHEN** o usuário troca a turma Matutina por Noturna durante a revisão
- **THEN** o histórico mostra a mudança de Matutina para Noturna, o novo pedido identifica o destino e uma aprovação tardia do pedido antigo é descartada
- **AND** corrigir dados ou escolher uma opção mantém o envio pendente até a aprovação do pedido atual

#### Scenario: Destino alterado ou dado protegido
- **WHEN** a página muda o destino após a revisão ou um campo privado muda entre propostas
- **THEN** o sistema revalida a ação e o destino e requer nova autorização se houver mudança material
- **AND** valores privados anteriores e atuais permanecem ocultos no resumo, no histórico e na alternativa textual
