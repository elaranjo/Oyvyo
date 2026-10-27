## Why

Abas, abas fechadas e visitas existem apenas em memória; cada reinício perde o contexto e sempre abre o Google. Um navegador utilizável precisa preservar continuidade, recuperar crashes e permitir que o usuário encontre e apague sua atividade.

## What Changes

- Registrar visitas confirmadas com URL, título, timestamp, contador e origem de transição, excluindo esquemas internos/sensíveis.
- Persistir histórico, abas abertas, ordem, aba ativa, janelas e lista de abas fechadas no store versionado fornecido pelo `ProfileContext`.
- Executar a política de startup resolvida por `browser-default-settings` (`new-tab`, `home-pages[]` ou `restore`) e recuperar crashes com fallback seguro para dados corrompidos.
- Criar UI pesquisável de histórico com exclusão por item, intervalo e limpeza total.
- Consumir o histórico importado existente em vez de descartá-lo, com deduplicação e importação idempotente.
- Não registrar histórico em contextos privados futuros e limitar retenção/volume.

## Capabilities

### New Capabilities

- `browser-history`: registro, importação, consulta, pesquisa, retenção e exclusão de visitas.
- `session-recovery`: persistência e restauração segura de abas, janelas e estado de startup.

### Modified Capabilities

- `browser-import`: persistir o histórico Chromium importado e informar resultados ao usuário.
- `tab-management`: serializar e restaurar ordem, aba ativa e histórico de abas fechadas.

## Impact

Afeta `src/main/tabs.ts`, `src/main.ts`, `src/browserImporter.ts`, preload/IPC e novas superfícies de histórico. Depende de `add-browser-profiles-default-settings` para `ProfileContext`, fundação de stores por perfil e schema/resolução da política de startup; esta change não cria nem edita essas preferências. Adiciona stores de domínio sobre essa fundação e testes de migração, crash recovery, isolamento de perfil e privacidade.
