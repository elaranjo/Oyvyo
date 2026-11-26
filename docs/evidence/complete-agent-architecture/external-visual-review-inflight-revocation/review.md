# Revogação no retorno da revisão visual

Em um candidato isolado, a primeira avaliação e a revisão separada receberam a imagem sintética enquanto autorizadas. Ao chegar a resposta da revisão, o harness revogou a autorização antes de entregar a resposta ao runtime. Embora o modelo tenha respondido `supported`, o runtime não declarou sucesso, não executou ação e suspendeu a tarefa; nenhuma requisição de imagem posterior à revogação foi observada. As duas imagens já transmitidas sob autorização não foram removidas retroativamente.

Uma única execução com injeção de política no proxy e modelo real. Não comprova todos os pontos de corrida, cancelamento de processamento remoto, interface real de consentimento ou renderer. Os critérios e hashes foram congelados antes da rodada; a ativação de produto continua bloqueada.

Repetição: três processos independentes (`external-visual-review-inflight-revocation`, `...revocation2`, `...revocation3`) tiveram parecer `supported` e revogação na chegada, com três suspensões, nenhuma ação e nenhuma nova imagem após revogação. A confirmação da política e o renderer continuam simulados; imagens anteriores haviam sido enviadas com autorização.
