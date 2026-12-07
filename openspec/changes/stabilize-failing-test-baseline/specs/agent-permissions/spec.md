## ADDED Requirements

### Requirement: Distinção contextual de navegação e dados pessoais
A política SHALL distinguir navegação comum em um link de entrada ou transferência de dados pessoais, considerando alvo, ação, finalidade e efeito previsto. Uma palavra que também nomeia um dado pessoal SHALL NOT, isoladamente, transformar um link de navegação sem efeito sensível em solicitação de dado pessoal. Os casos com efeito ou destino sensível SHALL continuar sujeitos à autorização aplicável e à política deny → allow → ask.

#### Scenario: Link de navegação comum
- **WHEN** a ação é navegar por um link rotulado “Passaporte” e o objetivo e contexto observados não indicam entrada, envio ou outro efeito sensível
- **THEN** o rótulo isolado não exige aprovação por tratar-se de dado pessoal

#### Scenario: Campo de documento pessoal
- **WHEN** a ação envolve preencher ou transferir número de passaporte ou outro dado pessoal
- **THEN** a ação permanece sensível e sujeita à autorização aplicável

#### Scenario: Contexto insuficiente ou operação sensível
- **WHEN** o rótulo de navegação não basta para excluir uma consequência sensível ou há uma regra de negação aplicável
- **THEN** o sistema preserva a decisão conservadora e não executa uma ação negada
