# Recuperação de efeito tipado incerto — parcial de 5.1

A recuperação operacional fecha uma ação interrompida como incerta depois de avaliações independentes novas. O histórico tipado agora aceita esse fechamento específico sem exigir ou inventar resultado do predicado nativo, cuja autoridade não sobrevive ao reinício. A ausência do resultado continua incompatível com efeito confirmado.

Uma fixture integra a finalização e o journal durável, acrescentando o histórico tipado à tentativa recuperada antes do commit; verifica incerteza, ausência de resultado nativo, dado literal e ação pendente. Outra fixture rejeita confirmação forjada. Não é um ensaio completo de crash com contrato tipado público nem comprova reentrada de referências privadas. A tarefa 5.1 permanece aberta.
