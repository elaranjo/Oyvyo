# Conferência do mecanismo de diagnóstico — tarefa 6.2

O critério permanece: completar ledger de hipóteses/estratégias/resultados, evidência nova e diagnóstico enviado ao raciocínio; verificar que reformular a mesma hipótese não reinicia tentativas e que estratégia alternativa precisa de base observável.

| Critério | Evidência atual |
| --- | --- |
| Hipóteses/estratégias/resultados | TaskAttemptRecord registra expectativa/hipótese, origem da estratégia, correlação e estados separados de proposta, operação, efeito/impacto e entrega. AttemptEvidence identifica operação e estado material sem guardar parâmetros/página/PNG. |
| Informação nova e diagnóstico | recovery_diagnosis projeta diagnóstico de estado, expectativa e trecho anterior do cache mais evidência corrente; mudança é informação para investigar, sem inferir progresso. Cache ausente, revisão anterior e parcialidade são tratados explicitamente. |
| Envio real ao raciocínio | Teste recovery_alternative_requires_native_basis_and_preserves_failed_hypothesis_counters inspeciona os payloads recebidos pelo servidor HTTP do planner: diagnóstico, expectativa e observações antes/depois estão presentes, dentro do limite existente. |
| Hipótese reformulada sem reset | A identidade do gate 6.1 ignora thought/expectativa reformulados como suposto progresso. O teste de ledger conserva a mesma identidade de operação em 40 formulações; a tentativa alternativa rejeitada mantém falhas acumuladas e sinal de falta de progresso. |
| Alternativa sustentada em fonte | O serviço recusa uma URL inventada antes do enqueue e aceita depois um controle observado. Bases de foco, destinos, histórico de navegação verificado e inspeção são conferidas nativamente; texto de confiança do modelo não é base. |
| Rejeições entre chamadas | Histórico separado de sinais guarda categoria/rota/correlação e hashes de proposta bem formada recusada. Uma nova chamada após descarte de proposta não executada recebe a rejeição anterior sem zerar contadores. Saída inválida não ganha hipótese inventada. |
| Limites | Ledger/sinais mantêm no máximo 32 entradas cada; sequência de sinais permanece acumulada. Os últimos registros são priorizados no resumo; identidade de repetição fica no histórico independente. Testes cobrem revisão antiga, resultado desconhecido e ausência de fonte. |

O fechamento é do mecanismo de 6.2. O julgamento causal/relevância do modelo deve ser comprovado nas avaliações reais/holdout de 9.x; um servidor sintético que propõe uma ação não o comprova. Critérios de origem que incluem esse comportamento semântico integral podem continuar parciais mesmo com o mecanismo concluído. Recuperação externa 6.4, assistência 6.5, journal/crash 7.x, qualidade/E2E 9.x e distribuição 10–11 conservam todo seu escopo. A matriz congelada não foi alterada.
