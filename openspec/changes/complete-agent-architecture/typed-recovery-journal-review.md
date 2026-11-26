# Histórico tipado através do journal — parcial de 5.1

Uma fixture grava uma tentativa autorizada com histórico tipado sanitizado no journal, recria o serviço, reivindica o checkpoint e executa observação, avaliação de efeito e avaliação de objetivo novas antes da finalização durável. O efeito permanece incerto e nenhum binding ou ação pendente é restaurado; o literal não aparece no journal.

A fixture monta diretamente o histórico tipado antes da gravação; ela não executa planejamento tipado real nem prova comportamento após crash do processo do navegador. A migração de registros anteriores do gate de repetição, referências privadas, recursos nativos, integração pública e avaliação real continuam abertas.
