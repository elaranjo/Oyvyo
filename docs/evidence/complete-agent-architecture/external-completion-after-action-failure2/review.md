# Repetição após falha de avaliação

Na execução original `...failure1`, duas respostas inválidas de conclusão foram injetadas após uma consulta sintética. O modelo de revisão considerou o resultado negativo recém-observado uma razão para repetir a mesma consulta, e ocorreram dois cliques sem novo resultado. O prompt e as respostas sintéticas foram preservados; a rodada falhou.

Uma reprodução direta do prompt real, com três repetições do caso negativo e três de controle com pré-requisito habilitado, aprovou indevidamente as três negativas com a orientação anterior. Com orientação explícita de que o resultado anterior não constitui, por si, novo pré-requisito, recusou as três negativas e aceitou os três controles. Esse ensaio direto usa os mesmos exemplos, não é holdout nem garantia semântica.

A orientação foi adicionada ao revisor Rust sem alterar as verificações de correlação ou citação. Três processos `...failure2` a `...failure4` injetaram novamente duas respostas inválidas após a primeira ação: em cada um, o revisor rejeitou duas propostas de repetição, houve somente um clique e o resultado foi suspensão sem falso sucesso. Componentes de chat e recibo foram reais em shell de teste; provider de falha injetado e página sintética. O cenário positivo de repetição justificada ainda precisa de avaliação integrada independente, e a falha anterior não foi apagada.
