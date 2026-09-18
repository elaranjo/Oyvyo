## Why

Operações básicas de produtividade — localizar texto, ajustar zoom, imprimir e agir sobre links/imagens — ainda não existem na experiência do navegador. Sem elas, mesmo navegação simples exige recorrer a outro browser.

## What Changes

- Adicionar busca na página com contagem, próximo/anterior, case option e fechamento por Escape.
- Adicionar zoom por origem dentro do `ProfileContext`, com `Ctrl/Cmd` + `+`, `-`, `0`, indicação, limites seguros e reset para o zoom padrão efetivo do perfil.
- Adicionar impressão e salvar como PDF com feedback de sucesso/cancelamento/erro.
- Criar menu contextual seguro para texto, links, imagens, mídia e página, incluindo abrir em aba de fundo e copiar.
- Adicionar salvar página, copiar URL e integração de compartilhamento quando suportada pelo sistema.
- Centralizar registro de atalhos e prevenir dupla execução entre renderer e conteúdo.
- Deixar tradução, reader mode, gerenciador de senhas/autofill e PiP explicitamente fora deste primeiro incremento.

## Capabilities

### New Capabilities

- `browser-page-tools`: find-in-page, zoom, impressão/PDF, menus contextuais e ações de compartilhamento/salvamento.

### Modified Capabilities

- Nenhuma.

## Impact

Afeta eventos de `webContents`, módulos de menu e impressão, preload/IPC, toolbar e registro de atalhos. Depende do hardening e se beneficia do modelo de navegação/abas estabilizado pelas mudanças anteriores.

## Dependencies

- **Required — `add-browser-profiles-default-settings`**: fornece `ProfileContext`, store de preferências por origem e resolução em camadas do zoom padrão efetivo.
- **Required — `upgrade-omnibox-navigation-experience`**: fornece snapshot confirmado e dispatcher de comandos/atalhos que estas ferramentas estendem.
- **Required — `restore-browser-security-boundaries`**: fornece preload/IPC seguros, validação de URLs e política de conteúdo usada pelos menus e operações privilegiadas.
