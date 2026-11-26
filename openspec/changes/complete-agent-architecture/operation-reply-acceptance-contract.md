# Decisão de operação antes da promoção — incremento de 1.2

O SDK confere a semântica da resposta de tarefa antes de adotar ACK, contexto de recuperação ou eventos. Além da família/campos e forma do estado, a fronteira exige agora a presença do estado nas famílias que o definem e valida:

- start: rota conhecida e fase coerente; existing_task preserva a fase existente, direct_chat pode completar sem ação;
- objetivo: revisão inteira positiva e changed booleano;
- pausa: Paused; resultado/descarte: Planning; cancelamento: Cancelled, Completed ou Failed;
- ajuda: mensagem textual e WaitingForHelp; suspensão: Suspended com motivo válido;
- retomada: Planning, revisão positiva e geração inteira não negativa;
- permissão: authorized igual ao approved enviado e fase Executing ou Failed correspondente;
- observação: geração enviada, fingerprint válido, timestamp inteiro não negativo e accepted_nodes inteiro entre zero e a quantidade transmitida;
- negativa: code não vazio e mensagem textual, sem tratar rejeição como confirmação bem-sucedida.

O pedido pendente armazena somente approved, geração e quantidade de nós para esses novos vínculos. Não retém outro exemplar de observação, texto de página, valor ou imagem. A conferência não decide risco, autorização ou transição pelo host: apenas exige que o recibo corresponda ao pedido e ao contrato Rust. Intervenção mantém validação do estado retornado sem inventar uma fase única para todos os seus resultados.

A prova sintética injeta 28 corrupções após ACK/recuperação válidos, incluindo fases conhecidas porém incompatíveis, decisão de permissão invertida nas duas direções, estado ausente, mensagem/rota inválidas e recibos de observação adulterados. Cada caso confere rejeição com recuperação e lifecycle inalterados. Retirar somente a nova chamada antecipada faz 19 casos falharem por promoção indevida; nove continuam barrados por guardas genéricas/ACK. A fonte é restaurada antes das verificações finais. Quatro testes positivos preservam chat direto, tarefa existente pausada, negativa de permissão e cancelamento de tarefa já completa.

Os métodos públicos mantêm suas verificações defensivas; a fronteira antecipada não usa exceção tardia como rollback do contexto. Não há presunção de rollback do produtor nem autorização de replay. 1.2 continua aberta para concluir revisão de capacidades/negociação, evidências de round-trip e demais fronteiras ainda não comprovadas; qualidade real, fluxo chat/UI, journal e distribuição mantêm suas tarefas específicas.
