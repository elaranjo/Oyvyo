## ADDED Requirements

### Requirement: Destino padrão de nova aba configurável pelo navegador
O gerenciador de abas SHALL usar a página interna de nova aba para criações sem URL explícita e SHALL preservar destinos explícitos usados por links, restauração de sessão e reabertura de aba fechada.

#### Scenario: Criação sem destino
- **WHEN** uma aba é criada sem URL explícita
- **THEN** seu destino inicial é a página interna de nova aba

#### Scenario: Criação por link
- **WHEN** uma página solicita uma nova aba para uma URL explícita
- **THEN** o gerenciador abre a URL solicitada sem passar pela página de nova aba

#### Scenario: Restauração de sessão
- **WHEN** uma aba persistida é restaurada com URL válida
- **THEN** o gerenciador restaura essa URL em vez de substituí-la pela página de nova aba

#### Scenario: URL interna no estado de aba
- **WHEN** a aba exibe a página interna de nova aba
- **THEN** seu título, URL apresentada e estado de segurança identificam corretamente o contexto interno
