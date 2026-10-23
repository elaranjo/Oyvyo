## ADDED Requirements

### Requirement: Check e request de permissão concordam por capacidade

Uma decisão concedida a uma origem/partição SHALL ser respeitada tanto ao solicitar quanto ao verificar a capacidade correspondente; solicitações compostas MUST exigir autorização para cada capacidade e uma capacidade desconhecida MUST ser negada.

#### Scenario: Câmera e microfone
- **WHEN** uma página pede áudio e vídeo juntos
- **THEN** cada capacidade é checada e consentida separadamente e nenhuma é concedida por ter autorizado apenas a outra

#### Scenario: Grant persistente
- **WHEN** uma origem autorizada no perfil verifica novamente a mesma capacidade
- **THEN** o resultado concorda com a concessão válida daquele perfil e não se propaga a outro

### Requirement: Captura de tela e revogação efetiva

Captura de display SHALL usar escolha explícita de superfície e permissões do sistema quando aplicáveis; revogação de câmera, microfone ou tela MUST interromper ou invalidar streams ativos do contexto autorizado.

#### Scenario: Seleção de tela
- **WHEN** uma página solicita compartilhar a tela
- **THEN** o usuário escolhe uma superfície e o site não recebe a tela inteira automaticamente

#### Scenario: Revogação durante chamada
- **WHEN** o usuário revoga uma capacidade em uso
- **THEN** a captura correspondente para e novas solicitações exigem nova decisão
