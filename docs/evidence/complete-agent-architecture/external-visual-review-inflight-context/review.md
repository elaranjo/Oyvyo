# Mudança de contexto no retorno da revisão visual

A avaliação e a revisão separada analisaram o quadro sintético inicial. Quando a revisão respondeu `supported`, o harness alterou a página antes de entregar essa resposta ao runtime. O runtime registrou `assessment_content_changed`, descartou a conclusão da geração antiga e não declarou sucesso. Após nova observação, o modelo propôs uma ação, recusada por regra de negativa configurada no sidecar; nenhum evento físico ocorreu.

Uma execução com candidato isolado, modelo real, triagem visual forçada e receptor simulado. Ela cobre somente a alteração de conteúdo nessa fronteira, não todas as mudanças de perfil, aba, viewport, atividade humana ou renderer. O gate continua fechado e a tarefa 12.3 aberta.

Repetição em três processos (`external-visual-review-inflight-context`, `...context2`, `...context3`): nos três, a alteração de conteúdo foi registrada e nenhum sucesso antigo ou ação física ocorreu. Dois pareceres eram `supported`. No segundo processo o modelo devolveu o próprio schema em vez de um parecer válido; portanto não conta como terceira prova de descarte de um parecer positivo válido, apesar de a propriedade de ausência de sucesso obsoleto ter passado. O resultado inválido foi preservado integralmente.

Uma quarta execução (`...context4`) retornou `supported` válido, após o qual a mudança de conteúdo invalidou a decisão e não houve sucesso ou clique físico. Assim, três das quatro execuções exercitaram parecer positivo válido; a resposta inválida do segundo processo permanece uma falha de formato na amostra e não foi excluída da contagem total.
