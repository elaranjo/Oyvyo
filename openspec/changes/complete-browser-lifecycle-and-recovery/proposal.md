## Why

Troca de perfil e abertura privada ainda podem sinalizar sucesso sem criar o contexto certo; fechamento de janela e shutdown também podem afetar outras janelas ou perder estado. Um navegador distribuído precisa preservar os dados corretos após fechar, reiniciar ou falhar.

## What Changes

- Conectar e concluir os fluxos de troca de perfil e janela privada, com isolamento, UI observável e limpeza da última partição privada.
- Aplicar fechamento por janela/aba correta, respeitar cancelamento de `beforeunload` e manter as demais janelas intactas.
- Capturar e persistir snapshots consistentes antes da destruição de views/janelas; restaurar abas e configurações após fechamento normal e oferecer recuperação após falha.
- Tornar falha de persistência explícita e recuperável para sessão e histórico, sem preferir uma versão antiga sobre fallback mais recente; preservar migração e limites de armazenamento.
- Tratar renderer sem resposta/destruído, abas com erro e interrupções de escrita com caminhos visíveis de recuperação.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `browser-profiles`: troca real do contexto da janela, abertura privada e encerramento seguro por perfil.
- `session-recovery`: snapshot completo e durável de janelas/perfis antes do teardown, com restauração verificável.
- `tab-management`: fechamento de aba/janela cancelável e escopado ao owner correto.
- `privacy-controls`: funcionamento e descarte comprovados da janela/partição privada.
- `browser-history`: persistência íntegra e recuperação após falha, inclusive no limite de retenção.

## Impact

- `src/main.ts`, tabs/close coordinator, registro de janelas, preload/UI, profiles, session, history stores em TypeScript e SQLite/Rust compartilhado.
- Exige primeiro o contexto confiável definido em `enforce-browser-context-isolation`; não altera a lógica funcional do agente.
