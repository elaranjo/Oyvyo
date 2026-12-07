# Recibo de integração no destino

Data: 2026-12-07

Repositório: `/Users/ernanelaranjo/Projects/Aether-Browser`

Branch: `development`

SHA validado: `d4538a1df3f5312f8385a616e7658a7f239ae901`

## Proveniência e escopo

- Base no início da integração: `3851ed2c8f8fc299c34f863f47be3c67d4a53444`.
- Commits locais de integração: `4f3c6e41` (integração do worktree revisado), `e22722f2` (auditoria reproduzível em clone limpo) e `d4538a1d` (tipo explícito no teste da auditoria).
- O SHA histórico do candidato `e83bbdc7c4d3f244bb99425ac18bc9bfd82c7448` não existe nesta cópia. A integração foi revisada por conteúdo e consumidores no checkout mantido; não se afirma integração de objetos Git nem equivalência por diff do candidato.
- O primeiro commit incluiu o código desta change junto das correções de baseline e da política de evidências que já estavam no mesmo worktree; teve 709 arquivos alterados, incluindo a remoção de 499 artefatos `docs/evidence` necessários para a verificação de árvore limpa. A remoção local de `--help` não foi incluída e permanece como alteração não commitada.
- A branch está `ahead 33, behind 1` em relação a `origin/development`. Não houve push, execução remota de CI ou alteração em `main`.

## Checkout limpo

Clone local independente em `/tmp/aether-browser-task-1-7-4f3c6e41`, detached no SHA validado. `git status --porcelain -uall` ficou vazio depois do build. O checkout de trabalho mantido permaneceu em `development`; nele, a única alteração pendente é a remoção local de `--help`.

Ambiente: Node `v24.22.1`, npm `11.19.1`, Rust `1.99.1 (58cf8f9c3 2026-10-13)`, macOS arm64.

## Verificações no SHA `d4538a1d`

| Verificação | Resultado |
|---|---|
| `npm ci` | Passou. O relatório do npm indicou 21 vulnerabilidades na árvore de dependências (18 moderadas, 2 altas, 1 crítica). |
| `npm run install:electron` | Passou; executado explicitamente após `npm ci`, conforme o passo de instalação usado pelo CI. |
| `npm run typecheck` | Passou. |
| `npm run lint` | Passou, 0 erros e 15 avisos de diretivas `eslint-disable` sem uso. |
| `npm run check:architecture:test` | Passou: 6 fixtures negativas/positivas e checker do projeto para 3 módulos protegidos. |
| `npm run verify:evidence-tree` | Passou: 3 testes e política da árvore rastreada. |
| `node src/scripts/verify_agent_baseline_audit.cjs` | Passou com 63 critérios, classificações preservadas (`1 implemented`, `49 partial`, `13 unproved`) e `acceptance: not-attested`; 221 caminhos de evidência local ignorados foram reportados como indisponíveis no clone. |
| `npm test` | Passou: 273 arquivos, 6.025 testes. Uma execução paralela anterior teve uma falha isolada na expectativa de segunda observação após mudança de contexto; o caso passou isolado em 20 repetições, a suíte serial passou 6.025/6.025 e uma execução paralela padrão subsequente também passou 6.025/6.025. A ocorrência foi registrada como intermitente, sem causa confirmada. |
| `cargo test --workspace --locked -- --test-threads=1` | Passou: sidecar 650 aprovados e 14 ignorados; core 156 aprovados; sem falhas. |
| `npm run build` | Passou. `rust-objcopy` emitiu aviso não fatal ao tentar strip porque o `libLLVM.dylib` não estava disponível; o perfil release terminou e o restante do build foi concluído. |
| `git diff --check` e `openspec validate consolidate-browser-architecture-boundaries --strict` | Passaram. |

## Limites da prova

Os resultados são locais em macOS arm64 e no SHA acima. Não comprovam CI remoto, outras plataformas, assinatura/release, provider real, consentimento de sistema operacional ou os 14 testes Rust que exigem modelos/artefatos locais. O relatório de vulnerabilidades do npm permanece sem correção nesta tarefa. A evidência do clone limpo valida o SHA `d4538a1d`; este recibo e a atualização da caixa 1.7 são documentação posterior.
