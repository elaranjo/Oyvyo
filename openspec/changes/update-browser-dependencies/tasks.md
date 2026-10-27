## 1. Inventário e linha de base

- [x] 1.1 Registrar versões exatas npm/Cargo e bibliotecas transitivas, classificando runtime/build/test e uso em instaladores; verificar inventário comparando `npm ls --all`, `cargo tree` e arquivos de cada pacote.
- [x] 1.2 Inventariar Electron/Chromium, Node/Rust, `robotjs`, SQLite, ONNX e llama staged com origem, hash, plataforma e ABI; verificar que cada binário dos três pacotes aparece no inventário.
- [x] 1.3 Executar auditorias npm e Rust com registry e banco de advisories acessíveis e conferir manualmente avisos do Electron/artefatos binários; verificar relatório com data, versão, condição de exploração e evidência, marcando explicitamente comandos inconclusivos.
- [x] 1.4 Capturar baseline de `typecheck`, `lint`, `test`, Rust, build e smokes no estado atual, separando falha preexistente de regressão; verificar relatório de resultados e causas reproduzíveis (inclusive restrição de localhost no ambiente de auditoria).
- [ ] 1.5 Definir toolchains e matriz suportada por macOS arm64, Windows x64 e Linux x64; verificar `npm ci`/`cargo build --locked` em host limpo de cada plataforma.

## 2. Upgrade de runtimes e bibliotecas

- [ ] 2.1 Atualizar Electron para série estável suportada e `@electron/rebuild`/`electron-builder` compatíveis; verificar criação de BrowserWindow, BrowserView, sandbox, sessions, popups, `beforeunload` e build de cada plataforma em Electron real.
- [x] 2.2 Migrar chamadas de Electron alteradas ou depreciadas sem desabilitar webSecurity/TLS/sandbox; verificar suíte de segurança e fixture HTTPS/popup em app empacotado.
- [x] 2.3 Atualizar React e React DOM com `@types/react`/`@types/react-dom`, adaptando root/eventos e UI; verificar `typecheck`, testes de UI e tab bar visível em build de produção.
- [x] 2.4 Atualizar TypeScript, ts-node e `@types/node` para versões estáveis compatíveis com Node declarado; verificar `typecheck` e build com versões fixadas.
- [x] 2.5 Atualizar esbuild, Vite transitivo de Vitest, Vitest, ESLint, plugins/typescript-eslint, Prettier e demais ferramentas do build; migrar configuração/API e verificar lint, testes, bundles e maps.
- [x] 2.6 Atualizar `ws`, `chrome-remote-interface`, `plist` e dependências diretas restantes não nativas; verificar navegação, protocolos, WebSocket e ausência de conflitos de peer dependencies.
- [x] 2.7 Atualizar SDKs e libs do agente incluídos no grafo distribuído sem mudar sua funcionalidade, incluindo `@anthropic-ai/sdk`, `@google/genai`, `@receptron/laya`, `ollama` e tipos associados; verificar compilação/build e smokes contratuais existentes.
- [x] 2.8 Atualizar crates diretas e transitivas do workspace, com migração de `rusqlite`, `reqwest`, `rustls`, `tokio`, `serde`, `ort`, `tokenizers` e dependências restantes; verificar `cargo test --workspace`, `cargo build --locked --release` e abertura do histórico/session store legado.
- [ ] 2.9 Atualizar `better-sqlite3`, tipos e `robotjs` para versões suportadas ou substituir componentes sem suporte; verificar rebuild no ABI do Electron, carregamento real e chamadas nativas em cada host.
- [x] 2.10 Atualizar versões, URLs e SHA-256 de ONNX e llama runtime por plataforma, mantendo compatibilidade de API; verificar staging/hash e `verify_packaged_resources` nos três instaladores.
- [x] 2.11 Resolver versões transitivas obsoletas ou vulneráveis por upgrade do ancestral, override justificado ou substituição, sem esconder divergência de peer deps; verificar `npm ls --all`, `cargo tree -d` e auditoria final.

## 3. Segurança, integridade e release

- [x] 3.1 Triar cada advisory aplicável a npm, Cargo, Electron e binários com condição real de uso, correção ou exceção datada/owner; verificar que nenhum alto/crítico alcançável permanece aberto no relatório final.
- [ ] 3.2 Fixar lockfiles, toolchain e hashes, criar inventário/SBOM da árvore final e cotejar dependências com asar e extraResources; verificar instalações limpas reproduzíveis por plataforma.
- [x] 3.3 Testar migração de perfis/sessões/histórico da versão anterior em cópias, incluindo retorno à versão anterior ou recuperação por backup; verificar contagens e dados em restart.
- [x] 3.4 Integrar auditoria e verificação de versão suportada ao CI com falha explícita se rede/base de avisos indisponível; verificar teste de gate com advisory simulado e auditoria inconclusiva.
- [ ] 3.5 Reexecutar `npm run typecheck`, `npm run lint`, `npm test`, `cargo test --workspace`, `npm run build`, smokes nativos e `openspec validate update-browser-dependencies --strict`; verificar exit zero e evidência dos três hosts sem atribuir EPERM local a falha do produto.
- [x] 3.6 Documentar versões finais, pacotes substituídos, riscos residuais, processo de atualização contínua e rollback de lockfiles/binários; verificar relatório anexável ao release candidate.
