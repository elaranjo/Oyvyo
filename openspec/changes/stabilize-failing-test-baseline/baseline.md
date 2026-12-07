# Baseline atual

## Execução

- Revisão: `67c169aa30ca494d993567ff4b9cd5cbcf02e2ad` (`Improve browser agent recovery and diagnostics`).
- Worktree antes da execução: limpa para arquivos versionados; a única entrada não rastreada era esta change OpenSpec.
- Node da `.nvmrc`: `24.22.1`, executado por `/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin`.
- Ambiente default também contém Node `v25.8.1`; não foi usado nas execuções abaixo.
- Rust: `rustc 1.93.1 (01f6ddf75 2026-02-11)`; Cargo `1.93.1`.
- Vitest: `PATH="$HOME/.nvm/versions/node/v24.22.1/bin:$PATH" npm test` — código 1; 269 arquivos, 68 testes falharam e 5.903 passaram; duração 121,39 s.
- Rust: `cargo test --workspace --locked -- --test-threads=1` — código 101; sidecar 643 passaram, 2 falharam e 14 foram ignorados; duração 23,50 s. `oyvyo-core` reportou 156 testes aprovados na execução.
- A análise inicial dos nomes falhos está em `tasks.md` e será reconciliada por caso na tarefa 1.2.

## Falhas Rust observadas

- `providers::tests::maps_a_slow_provider_to_a_bounded_timeout_error`: esperado `provider request timed out`, recebido `provider request failed` (`providers.rs:3303`).
- `tests::external_provider_errors_and_rejected_proposals_have_distinct_monotonic_counters`: esperado contador `1`, recebido `0` (`main.rs:13639`).

## Logs locais

- Vitest: `/tmp/stabilize-baseline-vitest.log`.
- Cargo: `/tmp/stabilize-baseline-cargo.log`.

Esta evidência representa somente as execuções locais desta revisão e plataforma; não demonstra aceitação de provider real, release ou outras plataformas.

## Validação final após estabilização

- Node `24.22.1`: `npm test` — código 0; 269/269 arquivos e 5.974/5.974 testes passaram (execução final completa).
- Node `24.22.1`: `npm run typecheck` — código 0 (`tsc --noEmit`).
- `cargo test -p oyvyo-core --locked` — código 0; 156 passaram, 0 falharam.
- `cargo test --workspace --locked -- --test-threads=1` — código 0; `oyvyo-agent-sidecar`: 645 passaram, 0 falharam, 14 ignorados; `oyvyo-core`: 156 passaram, 0 falharam; doc-tests: 0 casos.
- Os dois casos Rust inicialmente falhos passaram isoladamente e no workspace final. A falha inicial de revogação de lease também passou isolada e no Vitest completo; sua causa original não foi reproduzida nem atribuída.
- Uma execução intermediária do Vitest terminou com `ENOSPC` no volume local; após o próprio Vitest remover temporários e o espaço ser recuperado, a execução integral foi repetida e passou. A falha ambiental intermediária não representa falha persistente da suíte.
- Conclusão local: baseline de testes estabilizada para este checkout/macOS. Os resultados não atestam CI multiplataforma, aceite de provider real, empacotamento ou release. Os 14 testes Rust ignorados permanecem fora do escopo comprovado.
