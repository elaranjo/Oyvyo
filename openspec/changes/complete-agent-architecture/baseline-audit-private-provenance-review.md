# Proveniência parcial: recuperação e diagnóstico privados

O critério `unify-agent-verification-and-recovery:7.5` é o único classificado `implemented` na auditoria histórica. A classificação não foi renovada para o checkout atual. Esta revisão compara as referências de `private-recovery-closure` sem atribuir ao candidato atual os resultados antigos.

Em 2026-11-29, três das nove referências desse registro diferiam dos hashes da auditoria: `src/security/agent_diagnostics.ts`, seu teste e `src/scripts/verify_private_normal_isolation_main.cjs`. As demais seis coincidiam. A contagem histórica de duas referências alteradas em `tasks.md` descreve uma verificação anterior; não é a contagem atual.

| Arquivo | Congelamento do ensaio histórico | Auditoria histórica | Checkout examinado |
| --- | --- | --- | --- |
| `src/security/agent_diagnostics.ts` | `a11fd8dc6c7c1a68650fe6c9b048e9a1ef5117e88f925f8291f162864baf867e` | `840fb1cd8340cde77bbbc50f342549d6ed6a421fbb2f3414fd664d6a5ab3c26b` | `c020f1d8b6c4636b82e247e8ad3045bdd52c0d9c5ba9bd39940096d3ca1bc41f` |
| `src/tests/agent_diagnostics.test.ts` | `5a5afd0dbb4b56e1f8e04be53e26a3c46fd83c0e05f05ff5ec8450994a27fcd5` | `33384c63dbdc2bd8b2b37e1c0a51ed0f92ed26a4262448cbe0c0d952f212b94a0` | `df9582fb010cd920b5f68068bccafb38430c3bb35cc2e42c8d271ee29758063b` |
| `src/scripts/verify_private_normal_isolation_main.cjs` | `d6343bb0e0d705d49ae52e19b8ca972e8316ed109fb86fb30b540131a6a568bb` | `d6343bb0e0d705d49ae52e19b8ca972e8316ed109fb86fb30b540131a6a568bb` | `70c55e6e236754d53a2fa7bb817d0442cb57ce928ced469269299906e1affebf` |

As versões de diagnóstico identificadas pelos hashes da auditoria não foram encontradas entre as revisões Git retornadas por `git log --all` para cada caminho nem entre arquivos de mesmo nome sob `docs/evidence`. Essa busca limitada não demonstra inexistência em outros locais. Também não permite comparar semanticamente as duas versões ou inferir regressão.

As regressões atuais e as duas execuções sintéticas recentes estão descritas em [tasks.md](tasks.md). Elas cobrem componentes e dois fluxos integrados separados, com as limitações declaradas; não restabelecem a ligação histórica entre os arquivos acima nem atestam toda a mudança. Antes de atualizar a classificação ou o registro de evidência, reconciliar o restante dos vínculos, a procedência das revisões e os critérios de aceite aplicáveis.

Fontes: [auditoria histórica](baseline-audit.json), [congelamento do ensaio](../../../docs/evidence/complete-agent-architecture/private-recovery-closure/final-freeze.json), [revisão histórica do critério](private-recovery-closure-review.md) e arquivos atuais. Hash da auditoria examinada: `4570bbe3d7e7fe1a992b5c6dfc404d4f7db79a0e33b7b98f88112819d43d6128`.
