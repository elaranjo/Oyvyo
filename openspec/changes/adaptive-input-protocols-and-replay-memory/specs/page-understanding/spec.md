## ADDED Requirements

### Requirement: Reconhecimento de WAI-ARIA Comboboxes e Portais de Sugestões
O sistema SHALL identificar controles `role="combobox"`, inputs com `aria-autocomplete` ou `aria-haspopup="listbox"`, e popovers flutuantes associados (`role="listbox"` / `.pac-container` / `.ant-select-dropdown`), explicitando opções visíveis e estado de expansão.

#### Scenario: Input combobox com sugestões abertas
- **WHEN** um campo de autocomplete recebe texto e abre uma lista suspensa flutuante
- **THEN** o snapshot inclui as opções da lista associada como elementos interativos observados e sinaliza o estado expandido

### Requirement: Identificação Semântica de Seletores de Data e Calendários
O sistema SHALL detectar contêineres de datepicker e matrizes de calendário (`role="grid"`, `[aria-roledescription="datepicker"]`, `.calendar`, `.datepicker`), identificando botões de navegação de mês/ano e células de datas selecionáveis.

#### Scenario: Modal ou popover de calendário aberto
- **WHEN** um campo de data é clicado e renderiza uma grade de dias
- **THEN** o snapshot agrupa as células de datas com seus valores numéricos legíveis e controles de avanço/recuo de mês
