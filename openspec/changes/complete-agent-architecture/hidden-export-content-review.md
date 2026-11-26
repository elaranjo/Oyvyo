# Conteúdo oculto em exportações brutas

Incremento parcial de 2.6/8.2/9.2. Permanecem 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. O contrato tipado de expectativa continua aguardando decisão.

O leitor de texto renderizado não via um segredo sintético mostrado apenas na impressão, um valor em `meta` ou uma credencial em JSON inline. Com a observação e a política anteriores injetadas no Chromium real, os três casos liberavam PDF e HTML. `pdftotext` confirmou o segredo de impressão no PDF; `savePage(HTMLOnly)` confirmou os três valores nos HTMLs. Os arquivos contêm somente fixtures públicas sintéticas.

O script de observação agora fornece ao host um pacote transitório com markup e metadados, vinculado ao documento e à época de mutação. Ele é removido do objeto original antes de construir o contexto sanitizado. A elegibilidade privada em WeakMap exige inspeção completa e nenhuma perda de privacidade. O limite é 480.000 unidades UTF-16 de markup e 128 metadados, com nomes até 512 e valores até 4.096 unidades. Markup truncado não qualifica exportação; perda de capacidade de metadados bloqueia a observação. A política de URL copy/share continua separada.

Credenciais com chaves entre aspas passam pela redação, incluindo valor entre aspas com `&` e abertura de aspas cortada. Valores sensíveis aprendidos na inspeção usam a proteção volátil já existente da superfície física, inclusive após encerramento da tarefa. Não recebem referências executáveis. Falha de capacidade bloqueia a superfície; o pacote bruto é descartado também nesse caminho.

São 17 testes novos: 14 de política e três de retenção/bloqueio de observação privada. Treze falhas foram reproduzidas com a implementação anterior. Parte dessas falhas verifica o novo contrato reservado, que o leitor antigo não emitia; não é evidência de vazamento antigo de markup para prompts. O contraexemplo de exportação é a prova nativa separada. O fixture central do runtime foi atualizado para declarar o novo contrato.

Três processos Electron atuais executaram quatro casos cada. Os nove casos com conteúdo oculto negaram PDF/HTML antes de captura; os três controles públicos produziram PDF e HTML. As doze URLs públicas permaneceram elegíveis. Cada processo congelou seus inputs, terminou normalmente e teve os descendentes observados encerrados antes da remoção do perfil temporário. Uma preparação com manifesto ausente foi interrompida e limpa, sem resultado aceito. Três rodadas anteriores à correção de compatibilidade de aspas foram preservadas como diagnóstico; as rodadas aceitas usam os bytes finais.

Mudaram três dos 88 sujeitos compilados: runtime de observação, política de contexto e entrada privada. Rust e os outros 85 permaneceram iguais. A prova usa observação Chromium isolada, sanitização/seleção, impressão, gravação HTML e extração PDF reais. Não executa chat, modelo, consentimento, dispatcher completo ou seletor do SO. Evidências anteriores permanecem históricas.

Não é uma inspeção universal de arquivos: recursos externos, CSS/JS externo, roots fechadas, valores com rótulos arbitrários ou transformações e mutações posteriores continuam abertos. Os gates de qualidade, execução integral, plataformas e distribuição também permanecem. Evidência e verificações estão em `docs/evidence/complete-agent-architecture/hidden-export-content`.
