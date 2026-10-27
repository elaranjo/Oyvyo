## Why

O runtime de navegador e a cadeia de build dependem de bibliotecas com versões antigas e atualizações de segurança pendentes. Antes de distribuir o aplicativo, precisamos atualizar todo o grafo de dependências, comprovar compatibilidade nativa e estabelecer uma política contínua de correções e auditoria.

## What Changes

- Inventariar dependências diretas, transitivas e binários do produto em npm, Cargo, Electron/Chromium e runtimes nativos; atualizar **todas** as bibliotecas para versões estáveis suportadas, substituindo as incompatíveis ou sem manutenção.
- Corrigir vulnerabilidades aplicáveis ao modo como o projeto usa cada pacote, inclusive ferramentas de desenvolvimento e cadeia de release; documentar as exceções justificadas com prazo e responsável.
- Migrar APIs e tipos necessários após upgrades de Electron, React, TypeScript, bundler, lint/test, SQLite e crates; preservar sandbox, isolamento, perfis, navegação e recursos empacotados.
- Regerar lockfiles de modo reproduzível, verificar proveniência, hashes e binários por plataforma e executar matrizes automatizadas e smokes nativos.
- Estabelecer verificações recorrentes para obsolescência, advisories e suporte de Electron/Node/Chromium, com bloqueio de lançamento para riscos sem tratamento.

## Capabilities

### New Capabilities

- `browser-dependency-maintenance`: grafo de bibliotecas atualizado e rastreável, compatibilidade das versões distribuídas, tratamento de advisories e atualização contínua antes do release.

### Modified Capabilities

Nenhuma. As mudanças preservam o comportamento funcional atual; o contrato novo trata da integridade e do suporte do software distribuído.

## Impact

- `package.json`, `package-lock.json`, manifests/lockfile Cargo, toolchain, scripts de staging, checksums, build/CI, artefatos nativos e documentação de release.
- Chamadas de APIs afetadas pela migração, incluindo Electron sessions/BrowserViews, React, ferramentas de build e a persistência compartilhada com o sidecar; comportamento do agente permanece fora do escopo funcional desta série.
- Dependência para `enforce-browser-context-isolation`, `complete-browser-lifecycle-and-recovery`, `optimize-browser-runtime-performance` e `validate-browser-production-release`: cada uma deve ser revalidada na versão final do grafo.
