# Marcação de cartões e cliques

A coleta tratava qualquer elemento com classe ou `data-testid` contendo `card` como interativo. Uma região puramente informativa era, assim, oferecida ao planejador como alvo executável. Esses dois seletores amplos foram removidos. Cartões com papel interativo, atributo de clique, botão nativo, foco ou cursor de interação continuam sujeitos às regras existentes de coleta e verificação.

No Chromium, dois cartões estáticos deixaram de ser marcados e quatro cartões com sinal interativo foram marcados; seis verificações passaram. A suíte de percepção passou 32 testes, e a verificação nativa de alvos aninhados passou 11 casos. Em uma execução integrada com modelo externo, dois casos positivos conhecidos tiveram um clique cada e recibo, com contador de todos os cliques; não prova generalização.

Na reprodução dos três estados inconclusivos (`external-card-ambiguous1`), ambíguo e contraditório respeitaram o limite de um clique, mas o cenário estático de carregamento ainda clicou no botão “Aguarde carregamento” e reprovou. A mudança resolve somente a marcação de cartões sem evidência de interação. Um elemento cuja interação exista apenas em listener JavaScript sem papel, foco ou cursor pode deixar de ser detectado; isso exige avaliação mais ampla. O gate de produto segue fechado e a tarefa 12.3 permanece aberta.
