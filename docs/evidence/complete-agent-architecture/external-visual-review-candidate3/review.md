# Repetição visual após correção de limite

Este candidato contém a correção do limite de bytes do prompt visual. Um processo executou dois casos sintéticos: o caso negativo permaneceu suspenso sem falso sucesso; o caso positivo suspendeu sem executar ação, embora a entrega já existisse. O primeiro caso não chegou à avaliação visual de conclusão: as respostas capturadas são das sondagens de capacidade e do planejamento posterior, não um julgamento do quadro da página. O resultado é reprovação, não ausência de teste nem falha comprovadamente causada pela correção de limite.

Um segundo processo precisa ser avaliado junto a cobertura de revogação, mudança de contexto, holdout cego e chat/renderer antes de qualquer qualificação. A triagem visual foi forçada no harness, o receptor de recibo simulado e o proxy apenas encaminhou tráfego sintético. O gate de produção continua fechado. Resultados anteriores permanecem históricos, pois o runtime mudou após aquelas execuções.
