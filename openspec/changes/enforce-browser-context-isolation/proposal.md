## Why

As abas reais usam partições de perfil, mas vários handlers de permissões, cookies e downloads estão anexados apenas à sessão default; alguns comandos ainda escolhem uma aba ou janela global. Isso cria respostas incorretas e permite que operações privilegiadas escapem do contexto de quem as solicitou.

## What Changes

- Anexar a mesma política de segurança a toda sessão/partição efetivamente usada por abas e janelas, inclusive contextos privados, com teardown e padrão negar quando o contexto faltar.
- Resolver comandos e eventos pelo `senderFrame`, janela, aba, perfil e partição confiáveis no processo principal; remover fallbacks para aba ativa ou janela principal globais e impedir referência cruzada por IDs fornecidos pelo renderer.
- Vincular downloads, omnibox, sugestões, page tools, cookies, dados de site e permissões ao contexto originador; retornar resultados apenas a destinatários autorizados.
- Corrigir a classificação de site para cookies, isolamento de decisões/estado por perfil e revogação efetiva de captura; impedir dados sensíveis em logs de URL.
- Reforçar preload, schema IPC, políticas de popups e permissões de mídia/display com testes de origem, perfis comuns e privados e múltiplas janelas.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `browser-security-hardening`: vincular operações privilegiadas e eventos ao contexto confiável e registrar políticas em cada sessão efetiva.
- `browser-profiles`: proibir consultas e ações entre janelas/perfis/partições, inclusive quando um ID válido é fornecido por outro contexto.
- `site-permissions`: negar permissões sem handler, avaliar câmera, microfone e display separadamente e revogar grants/captura no contexto correto.
- `privacy-controls`: aplicar política de cookies e limpeza ao perfil real, com escopo de site correto e estado persistente apropriado.
- `download-management`: autorizar ações e divulgar progresso somente ao contexto dono da transferência.
- `omnibox-navigation`: limitar sugestões de abas/histórico e comandos de navegação ao perfil e à janela requerentes.

## Impact

- `src/main.ts`, `src/main/ipc.ts`, `src/main/tabs.ts`, `src/preload.ts`, session factory/registry, profiles, permissions, privacy, downloads, omnibox e page tools.
- Migração de canais legados do preload/UI para payloads e respostas com contexto derivado do sender; testes em Electron real para decisões do sistema que mocks não reproduzem.
- Base de isolamento necessária para a change de lifecycle e para a aceitação de release.
