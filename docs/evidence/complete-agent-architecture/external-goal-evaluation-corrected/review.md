# Avaliação de desenvolvimento com provedor externo

Três casos sintéticos foram congelados antes da execução corrigida, com três tentativas por caso. Cada tentativa criou nova janela, contexto, sidecar e perfil temporário; todas compartilharam um mesmo processo Electron e a mesma família de página. Portanto, não são três execuções independentes do aplicativo completo nem um holdout. O modelo `deepseek-v4.1-flash:cloud` foi acessado pelo Ollama local com processamento remoto. Não foram enviados screenshots ou dados privados.

Na execução corrigida, 3/9 tentativas passaram no critério pré-definido: as três em que não houve entrega terminaram sem sucesso falso. As três entregas já existentes terminaram suspensas sem clique; nas três entregas pendentes, o clique foi executado e a página mostrou a entrega, mas o agente terminou suspenso. Assim, houve 6/9 falhas de conclusão esperada, zero sucesso falso e zero clique desnecessário na execução corrigida. Suspensão não é conclusão de tarefa.

A primeira série, preservada em `../external-goal-evaluation`, não qualifica comportamento de clique: a allowlist do próprio ensaio rejeitava `clickId`. O corpus corrigido foi congelado separadamente antes de sua série e permite esse comando. Ambos os conjuntos são de desenvolvimento, compartilham estrutura e não comprovam generalização.

Os diagnósticos registram propostas rejeitadas e análise inconclusiva, mas não isolam ainda se a causa é formato, conteúdo, orçamento, modelo ou integração. A tarefa 12.3 continua aberta: faltam análise causal, correções e reavaliação, casos críticos adicionais, holdout independente e screenshots sintéticos autorizados. Nenhum teste altera a matriz de aceite ou aprova release.
