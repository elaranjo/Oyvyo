## ADDED Requirements

### Requirement: Protocolo Atômico de Preenchimento de Comboboxes
O executor SHALL suportar o ciclo atômico de interação com comboboxes (`replaceText` seguido de seleção por clique ou teclado `ArrowDown + Enter`), garantindo foco, digitação e fixação do item selecionado.

#### Scenario: Preenchimento e confirmação de sugestão
- **WHEN** um comando de digitação é direcionado a um campo de busca/combobox
- **THEN** o executor foca e digita o texto, permitindo subsequente confirmação do nó de sugestão sem perda de foco

### Requirement: Interação com Datepickers e Calendários
O executor SHALL suportar preenchimento direto formatado (`DD/MM/AAAA`) para inputs de data ou despacho de cliques em células de datas na matriz do calendário ativo.

#### Scenario: Seleção de data em popover de calendário
- **WHEN** o alvo da ação for uma célula de dia dentro de um calendário aberto
- **THEN** o executor despacha o clique nas coordenadas da célula e valida a fixação da data no formulário
