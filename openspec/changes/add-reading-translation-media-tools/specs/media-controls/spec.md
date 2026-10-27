## Purpose

Adiciona controles de reprodução e picture-in-picture sobre o estado canônico de mídia/áudio pertencente à capability tab-productivity.

## ADDED Requirements

### Requirement: MediaState é consumido, não redefinido
Os controles SHALL consumir identidade de sessão, audibilidade e mute do `MediaState` publicado por `tab-productivity`, e MUST NOT manter um segundo owner desses campos.

#### Scenario: Áudio ou mute muda
- **WHEN** `tab-productivity` publica novo `MediaState`
- **THEN** os controles refletem o snapshot canônico sem emitir estado paralelo de áudio/mute

#### Scenario: MediaState indisponível
- **WHEN** a dependência não fornece sessão de mídia válida
- **THEN** play/pause e picture-in-picture ficam indisponíveis de forma clara

### Requirement: Play e pause coerentes com sessão ativa
Quando a sessão canônica e a mídia suportarem, o navegador SHALL permitir play/pause por ação do usuário e SHALL reconciliar o resultado efetivo publicado pelo `MediaState`.

#### Scenario: Pausar mídia
- **WHEN** o usuário aciona pause em uma sessão suportada
- **THEN** a página recebe o comando e o controle só mostra paused após confirmação do estado efetivo

#### Scenario: Comando recusado
- **WHEN** a página, autoplay, DRM ou estado da mídia impede a ação
- **THEN** o controle preserva o estado efetivo e apresenta falha recuperável

### Requirement: Picture-in-picture pertence à sessão da aba
O navegador SHALL permitir entrar/sair de picture-in-picture para vídeo elegível após gesto do usuário, vinculando a sessão à aba/document generation canônicos.

#### Scenario: Vídeo elegível
- **WHEN** o usuário solicita picture-in-picture para a sessão ativa compatível
- **THEN** a mídia entra no modo nativo e o estado é associado à aba de origem

#### Scenario: Mídia incompatível
- **WHEN** não há vídeo elegível ou a operação é bloqueada legitimamente
- **THEN** a ação fica unavailable ou informa falha sem alterar playback

#### Scenario: Origem é encerrada
- **WHEN** a aba fecha, crasha ou navega de forma incompatível
- **THEN** a sessão picture-in-picture e seus controles são limpos sem registro órfão
