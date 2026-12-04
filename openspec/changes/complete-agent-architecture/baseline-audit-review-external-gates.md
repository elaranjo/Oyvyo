# Revisão parcial da auditoria: distribuição e visão externa

Revisão em 2026-11-29 de quatro critérios históricos classificados `unproved`. A matriz atual e a auditoria preservam os mesmos vínculos desses critérios; os hashes abaixo identificam os arquivos examinados. Esta revisão não renova `baseline-audit.json`, não atesta o candidato e não afirma que todos os demais vínculos históricos foram examinados.

| Critério original | Reavaliação e prova ainda necessária |
| --- | --- |
| `rust-agent-sidecar-architecture:8.2` | A assinatura e a notarização dos artefatos finais para cada alvo continuam sem aceite na tarefa 10.5. Fluxo ou pacote não assinado não provam assinatura válida nem carregamento de todas as bibliotecas nos candidatos finais. Manter sem prova. |
| `rust-agent-sidecar-architecture:8.3` | A instalação limpa e os ciclos de upgrade, reinstalação, remoção e rollback permanecem abertos em 10.6. O requisito histórico de aquecer Laya foi substituído pela direção de modelos externos; não atribuir o escopo substituído ao produto atual. As provas de distribuição atuais continuam necessárias por alvo. Manter sem prova. |
| `unify-agent-verification-and-recovery:9.8` | O ensaio sintético OpenAI de capacidade visual registrou tarefa suspensa, sem resposta final. Ele não comprova a estratégia executada e verificada nem a comparação completa com configuração sem externo. O controle direto não passou do preflight. Manter sem prova para o critério completo. |
| `agent-proactive-task-completion:8.3` | O mesmo ensaio registra operação visual e captura instrumentadas, mas não demonstra o conteúdo recebido pelo provider nem conclusão fundamentada. O preflight direto falhou antes de executar os casos. Permanecem pendentes a prova de recepção do frame/expectativa e a separação dos resultados por causa no protocolo de aceite. Manter sem prova. |

Os cenários de distribuição `rust-agent-sidecar-runtime:05`, `:06` e `test-coverage:09`, e os cenários visuais `test-coverage:06–08`, estão `not-run` na matriz para seu protocolo de aceite. Isso não apaga ensaios relacionados fora desse protocolo.

Fontes examinadas: [tarefas](tasks.md), [matriz](acceptance-matrix.json), [auditoria histórica](baseline-audit.json), [ensaio OpenAI](../../../docs/evidence/complete-agent-architecture/boot-external-models-20261128/real-openai-capability-codes-1.json) e [preflight direto](../../../docs/evidence/complete-agent-architecture/boot-external-models-20261128/direct-openai-visual-boolean-1.json). O campo `passed` do coletor do primeiro ensaio refere-se à coleta; o chat ficou `suspended`.

SHA-256 no exame: auditoria `4570bbe3d7e7fe1a992b5c6dfc404d4f7db79a0e33b7b98f88112819d43d6128`; matriz `1e624b1d363a76eb25f727d5418156ae0d0569c1f0a37e6b53c425082c3191f0`; ensaio OpenAI `7807a86bf3519caf5144c9dbcd27adb98ea71b5f9b3e25f4b66f9e6ba93cf3f0`; preflight direto `ecc078ea4a4be1b53fdd957c3d22863557629701fc1aacb89c635796cdde3737`.
