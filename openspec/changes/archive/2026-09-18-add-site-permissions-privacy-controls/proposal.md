## Why

O navegador só confirma ações do agente; páginas não têm fluxo explícito para câmera, microfone, localização, notificações ou clipboard, e o usuário não consegue revisar dados armazenados por sites. Isso impede decisões informadas e controle de privacidade.

## What Changes

- Registrar handlers Electron de verificação e solicitação de permissões com política deny-by-default para origens inválidas ou solicitações sem gesto apropriado.
- Mostrar prompts por origem com permitir uma vez, permitir sempre e bloquear, mantendo permissões de sites separadas das permissões do agente.
- Criar painel por site e página global para revisar/revogar decisões e dados armazenados.
- Permitir limpar cookies, cache e storage por origem, intervalo ou total, preservando preferências quando solicitado.
- Adicionar janela privada com partição não persistente e garantias de não gravar histórico, permissões duráveis ou sessão.
- Definir o fechamento do último contexto privado com downloads ativos: confirmar cancelamento ou manter host transitório até o término, preservando arquivos salvos mas nunca metadados/histórico privado.
- Incluir controles iniciais de cookies de terceiros e telemetria/diagnóstico sem conteúdo sensível.

## Capabilities

### New Capabilities

- `site-permissions`: solicitação, decisão, persistência, consulta e revogação de permissões por origem.
- `privacy-controls`: limpeza de dados, políticas de cookies e navegação privada isolada.

### Modified Capabilities

- `browser-security-hardening`: complementar o isolamento com políticas de sessão e origem aplicadas às permissões e partições.

## Impact

Afeta `session`, criação de views/janelas, armazenamento de preferências, preload/IPC, indicador de site e configurações. Depende de `restore-browser-security-boundaries` para que origem, TLS e partições sejam confiáveis, de `add-browser-profiles-default-settings` para `ProfileContext`, e coordena o ciclo privado de downloads com `add-web-download-management`.
