## ADDED Requirements

### Requirement: Página pode entrar e sair de fullscreen com segurança

Uma página autorizada SHALL poder solicitar fullscreen para conteúdo e retornar à UI normal pelo controle do usuário; essa transição MUST permanecer vinculada à janela/aba originadora e respeitar decisões de segurança da plataforma.

#### Scenario: Vídeo solicita fullscreen
- **WHEN** pessoa ativa fullscreen de vídeo na aba
- **THEN** o conteúdo ocupa o espaço apropriado e ESC/controle de saída restaura barra, foco e tamanho anteriores

#### Scenario: Outra janela permanece normal
- **WHEN** fullscreen está ativo na janela A
- **THEN** a janela B mantém seus próprios bounds e controles, sem receber eventos ou estado de A
