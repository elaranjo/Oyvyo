## Why

Depois das ferramentas básicas, ainda faltam recursos que tornam leitura multilíngue e consumo de mídia confortáveis: reader mode, tradução, picture-in-picture e controle de áudio. Esses recursos exigem detecção e estado próprios e não cabem com segurança no pacote de operações cotidianas.

## What Changes

- Detectar páginas elegíveis e oferecer reader mode interno, sanitizado e reversível.
- Permitir tradução por adapter HTTP configurável compatível com LibreTranslate, somente via HTTPS, com consentimento explícito para envio remoto e estado unavailable claro.
- Consumir o `MediaState` e áudio/mute pertencentes a `improve-tab-productivity`, adicionando apenas play/pause e picture-in-picture para mídia compatível.
- Preservar acessibilidade, CSP e isolamento nas páginas internas geradas.
- Tornar providers de tradução substituíveis e desativáveis por política de privacidade.

## Capabilities

### New Capabilities

- `reading-mode`: extração, apresentação e personalização de conteúdo legível em página interna segura.
- `page-translation`: detecção, consentimento, tradução e restauração do conteúdo original.
- `media-controls`: play/pause e picture-in-picture construídos sobre o `MediaState` canônico de tab productivity.

### Modified Capabilities

- Nenhuma.

## Impact

Afeta conteúdo de páginas, páginas internas, toolbar/tabstrip, settings e integração HTTP de tradução. Depende de `restore-browser-security-boundaries` (`internal-page-registry`), `establish-browser-profile-foundation`, `improve-tab-productivity` (`MediaState`) e `improve-browser-accessibility-responsive-ux`. Não redefine áudio/mute nem cria scheme/router interno próprio.
