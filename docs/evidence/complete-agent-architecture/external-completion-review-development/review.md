# Estudo exploratório da revisão de conclusão

O protocolo e o script foram congelados antes da execução. O modelo autorizado `deepseek-v4.1-flash:cloud` via Ollama respondeu corretamente aos seis exemplos sintéticos em três repetições cada: 18/18 classificações esperadas, zero falsos positivos nesses exemplos. A matriz inclui entrega presente, ausente, identificador errado, carregamento e resposta correta/incorreta de saldo. `results.json` preserva cada resposta.

Essas chamadas diretas ocorreram no mesmo processo, sem navegador, sidecar, chat, imagens, holdout ou perturbações de contexto; os exemplos são de desenvolvimento, não qualificam o modelo nem satisfazem as três execuções independentes exigidas. O mesmo modelo pode errar de forma correlacionada. O componente inicial de parsing, vínculo, prompt e gate está fora do caminho ativo e tem testes de componente; ainda não existe integração ou qualificação de produto. O problema do ensaio anterior permanece aberto.

Validação local: 12 testes `completion_review.test.ts` aprovados e `tsc -p tsconfig.build.json --noEmit` aprovado. A verificação genérica `tsc --noEmit` falhou em `src/tests/rust_sidecar_client.test.ts:597` por comparação de literais incompatíveis, fora dos arquivos alterados para o componente; não foi corrigida ou atribuída a esta alteração sem diagnóstico adicional.
