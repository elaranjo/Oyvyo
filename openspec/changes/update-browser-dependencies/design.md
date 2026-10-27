## Context

Ver `proposal.md` e `specs/browser-dependency-maintenance/spec.md`. `package.json` fixa Electron 39, React 18, esbuild 0.20 e Vitest 1; há `package-lock.json`, `Cargo.lock`, `robotjs`/SQLite nativos e scripts que baixam ONNX/llama por versão/hash. O build distribui três plataformas. A auditoria preliminar ficou inconclusiva porque o registry npm não estava acessível no ambiente de investigação; não se pode tratar isso como ausência de advisories. O repositório tem alterações preexistentes e nenhuma delas deve ser sobrescrita por instalação sem inspeção.

## Goals / Non-Goals

**Goals:** migrar todo o grafo direto/transitivo sem deixar componentes de produção em séries sem suporte; permitir verificação repetível de segurança e proveniência; manter perfis, dados e binários nativos operantes.

**Non-Goals:** alterar funcionalidades do agente ou exigir uma versão major nova de biblioteca que não tenha release estável; a evidência do app empacotado permanece gate final de `validate-browser-production-release`.

## Decisions

1. **Inventário antes da resolução.** Registrar versões npm/Cargo instaladas, fontes, função de cada pacote, artefatos extras e cadeia de build, distinguir uso em runtime/build/test. Consultar advisories oficiais e suporte corrente durante implementação, sem presumir que números da investigação seguem atuais. Alternativa de apenas `npm update`/`cargo update` ignora majors, binários fora do registry e biblioteca abandonada.
2. **Atualizar por fatias compatíveis, mas concluir o grafo inteiro.** Ordem: toolchain Node/Rust e npm/Cargo, Electron/Chromium e APIs, React/renderer, build/test/lint/types, dependências nativas/runtime e crates da persistência; revisar transitivas após cada atualização. Fazer migrações e testes no mesmo bloco, guardando commits reversíveis. Não aceitar lockfile novo com imports/binários antigos ou dependências transitivas vulneráveis por falta de override fundamentado.
3. **Nativos e assets são parte do grafo.** Recompilar módulos para o ABI do Electron efetivo, validar `robotjs`/SQLite ou escolher substituto mantido, atualizar versão e hash dos artefatos ONNX/llama e conferir origem/assinatura quando disponibilizada. Fazer `npm ci`, `cargo build --locked` e staging em cada host. Alternativa de testar só TypeScript ignora falhas de carregamento do app instalado.
4. **Triagem de segurança por alcançabilidade.** Separar advisory de ferramenta de desenvolvimento, empacotamento e app; registrar condição, exposição real, correção e data. Uma exceção só é válida com prova de não alcançabilidade, responsável e prazo; advisory aplicável alto/crítico bloqueia. O CI falha explicitamente se a auditoria não rodou, em vez de publicar uma matriz vazia.
5. **Reprodutibilidade e compatibilidade.** Fixar lockfiles, toolchains e hashes; comparar inventário/SBOM com conteúdo do pacote e executar smokes de dados/perfis/isolamento contra update da versão anterior. Excluir bibliotecas do agente da refatoração funcional, mas incluí-las na atualização e auditoria quando fizerem parte do grafo do aplicativo distribuído, conforme pedido de atualizar todas.

## Risks / Trade-offs

- [Majors simultâneas escondem regressão] → commits por família, testes após cada fatia e matriz nativa final com as versões combinadas.
- [Dependência nativa sem suporte na nova ABI] → adaptar ou substituir antes de promover Electron; não manter versões antigas de Chromium só para preservar módulo.
- [Advisory em transitive sem correção direta] → atualizar ancestral, usar override somente com compatibilidade comprovada ou substituir componente.
- [Rede/registry indisponível] → marcar auditoria pendente e impedir gate de release, sem alegar segurança aprovada.

## Migration Plan

1. Capturar baseline e backups de lockfiles, versionar inventário. 2. Atualizar famílias, adaptar código e verificar testes. 3. Construir instaladores nos hosts alvo e migrar perfil de versão anterior em cópia. 4. Auditar árvore final/artefatos, gerar relatório e bloquear publicação até gate. Rollback restaura lockfiles e versões anteriores; migração de dados deve manter leitor compatível ou backup de perfil recuperável.
