# Recibo de aceite · Marco B

**Candidato local:** branch `development`, sem remote configurado  
**SHA funcional integrado:** `e83bbdc7c4d3f244bb99425ac18bc9bfd82c7448`  
**Ambiente:** macOS arm64, Node 24.22.1, Rust 1.93.1  
**Publicação:** nenhuma. O teste de pacote foi executado localmente com publicação desabilitada.

## Verificações reproduzidas

Todos os comandos abaixo foram executados no candidato do SHA indicado:

| Comando | Resultado |
| --- | --- |
| `npm run typecheck` | passou (`tsc --noEmit`) |
| `npm run lint` | passou, sem erros ou avisos |
| `npm test -- --reporter=dot` | 271 arquivos; 5.989 testes passaram, nenhum falhou |
| `CARGO_TARGET_DIR="$PWD/crates/oyvyo-agent-sidecar/target" CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=1 cargo test --workspace --locked -- --test-threads=1` | sidecar: 647 passaram, 14 ignorados; core: 156 passaram; doc-tests: 0; nenhuma falha |
| `npm run build` | passou; bundle UI, preloads e ícones gerados |
| `git diff --check` | passou |

## Trilhas executáveis e código

- [Avaliação de efeito](../../../src/core/effect_assessment.ts) e [teste de runtime](../../../src/tests/browser_task_runtime.test.ts): efeito não confirmado não avança a tarefa; evidência insuficiente permanece incerta; observação invalidada é descartada. Os testes relevantes incluem `keeps command success separate from an unconfirmed page effect` e casos de reavaliação após navegação.
- [Propriedade da captura visual](../../../src/core/visual_frame_lease.ts) e [testes da lease](../../../src/tests/visual_frame_lease.test.ts): liberação única após avaliação, descarte por revogação e cancelamento antes do despacho. O runtime exercita as saídas em [browser_task_runtime.test.ts](../../../src/tests/browser_task_runtime.test.ts), incluindo `captures a pre-action frame only when triage explicitly requires comparison`, `discards a pre-action capture completed after consent was revoked even if consent is restored later` e `drops a captured pre-action frame when cancellation arrives before dispatch`.
- [Consultas de abas](../../../src/main/tabs.ts): `getBrowserTab`, `getBrowserTabsForWindow` e `getBrowserTabsInOrder` atendem consumidores com escopo apropriado. `getBrowserTabsSnapshot` retorna cópia somente leitura. [Testes de atalhos/reordenação](../../../src/tests/tabs_shortcuts_and_reorder.test.ts) validam a ordem e o isolamento do snapshot; mocks dos consumidores agora controlam os três acessores em [mock_browser_tab_inventory.ts](../../../src/tests/helpers/mock_browser_tab_inventory.ts).
- [Projeção de campos Rust](../../../crates/oyvyo-agent-sidecar/src/action_field_projection.rs): implementação única usada pelo planejador, com caracterização de ordenação, serialização, UTF-8 e orçamento em bytes.
- [Composição de inicialização](../../../src/main/sidecar_startup.ts) e [contrato de startup](../../../src/tests/sidecar_startup_contract.test.ts): a continuação da janela não espera a inicialização do sidecar; a sincronização de credenciais é acionada quando elas estão disponíveis. Os caminhos de desenvolvimento e pacote também têm cobertura em [agent_runtime_paths.test.ts](../../../src/tests/agent_runtime_paths.test.ts).

## Smoke de pacote

O alvo é `darwin arm64`, artefato local `release/mac-arm64/Oyvyo.app`. No candidato integrado em `d9c7f313`, `npm run package:dir:mac` gerou o pacote e `node src/scripts/verify_packaged_resources.cjs darwin arm64` aprovou seus recursos. O SHA final `e83bbdc7` só acrescenta correções às fixtures de teste; o build de produção foi repetido nele. O builder não assinou o app: as identidades de assinatura disponíveis estavam expiradas. Esse smoke valida empacotamento e recursos nesse host, não assinatura, execução em outra máquina ou publicação.

## Revisão de compatibilidade

- O repositório é um aplicativo desktop; a troca de `getBrowserTabs()` por acessores e snapshot copiado é interna a `src/main/tabs.ts`, não altera uma API de pacote publicada. Consumidores de produção foram migrados para consultas por ID, janela ou iteração ordenada. Os testes que preparavam mapas agora stubam as consultas reais e mantêm inventário mutável onde precisam simular fechamento.
- A extração para `effect_assessment.ts`, `visual_frame_lease.ts`, `sidecar_startup.ts` e `action_field_projection.rs` reorganiza implementação interna. Não houve mudança no protocolo do sidecar, em IPC renderer/main, nem em serialização de estado persistido ou formatos de arquivo.
- Typecheck, lint, suíte completa, testes Rust e build foram executados no SHA acima após a migração dos mocks. O SHA funcional não altera os contratos persistidos existentes.
