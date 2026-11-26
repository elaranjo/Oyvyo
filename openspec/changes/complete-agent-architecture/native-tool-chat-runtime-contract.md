# Ferramentas nativas no chat/runtime — 8.2 parcial

## Caminho ativo

`handleChatInput` fornece o dispatcher real a `runBrowserTask`. O runtime negocia contract/actions/dispatch/observation antes de anunciar serviços executáveis e constrói o contexto a partir da tarefa, janela, perfil, aba, revisão, geração e fingerprint correntes. A descoberta atual oferece somente os seis serviços compartilhados de busca/zoom; abas/exportação/clipboard/share não passam a funcionar por terem schema. Não há remetente IPC fabricado nem executor concorrente.

O envelope `nativeTool` em `ActionCommand` serve para aprovação/progresso. `ActionAgent` o recusa antes de conectar CDP; o runtime chama exclusivamente `executeTaskTool`, passando a autoridade Rust e o testemunho do documento isolado. O classificador de apresentação respeita os pisos do contrato nativo. A entrada chat liga/desliga o bloqueio manual do dispatcher no seu ciclo busy/finally; o harness confere que a proteção está inicialmente desligada, ativa durante o chat e liberada ao terminar.

A admissão reconfere página, escopo, revisão, geração, cancelamento, atividade e orientação do usuário. Orientação recebida nesse intervalo é preservada e incorporada, não consumida como simples booleano. Negativa antes do efeito descarta a ação e emite encerramento operacional correspondente; cancelamento tem sinal próprio e não depende da preferência de imagens remotas. Resultado `dispatched` de find continua distinto de `succeeded` no recibo Rust e não gera feedback de falha só por não ser síncrono.

## Evidência e conclusão

A cada observação pertinente, o runtime coleta o readback nativo com o mesmo mecanismo de leitura isolada do documento, confere novamente a página e transmite o pacote a `agent_observe`. O digest devolvido pelo SDK correlaciona a evidência. O pacote e seu digest não são confundidos com assinatura de mutação da página. Leitura nativa é repetida após avaliação de efeito e de entrega: alteração de zoom/find sem mutação DOM também invalida o raciocínio antigo.

Os schemas e parsers dos avaliadores aceitam `native_after` somente se o pacote foi realmente observado; prompts e triagem o apresentam em campo próprio, fora do texto da página. A citação é convertida para `native_tool_observation` com geração e digest correntes. Conclusão textual sem quote exige citação nativa efetiva e confiança suficiente, preservando as guardas Rust de estado suficiente e efeito verificado. Uma citação inventada de página continua inválida. A resposta ao usuário distingue evidência nativa de avaliação visual; a UI apresenta a aprovação como ferramenta do navegador nas traduções existentes.

`find` inicia explicitamente uma pesquisa (`findNext:false`); somente `find_next` avança na sessão da tarefa. A nova busca não herda silenciosamente a posição de uma sessão anterior com a mesma query.

## Contexto e lifecycle encontrados na integração

O cenário find → avaliação pending → find_next excedia o orçamento de prompt quando as instruções nativas eram anexadas após alocar as evidências. A montagem agora reserva o espaço do contexto nativo e do readback antes de selecionar evidências, preservando o limite de7000 bytes e strings JSON completas. Contexto que não cabe continua recusado antes da inferência/despacho; um teste usa128 abas permitidas para comprovar a recusa sem chamada ao provider.

O uso do BrowserManager real também revelou uma continuação de estabilização após timeout/desconexão. O waiter agora limita a observação DOM ao prazo, confere fechamento/revisão antes de iniciar a fase seguinte e não declara estabilização quando só parte das condições foi satisfeita. Testes cobrem prazo, disconnect e componente incompleto. Isso corrige esse caminho tardio; não fecha toda a observação/lifecycle de3.3 ou4.7.

## Prova

`src/scripts/smoke_native_tool_chat.cjs` usa a entrada de produção `handleChatInput`, runtime compilado, BrowserManager/CDP/AgentWorld, percepção, dispatcher Electron e Rust release reais. O registro de abas e os modelos são fixtures. Há cinco entregas controladas: zoom_set/get/reset, find e uma tarefa com find seguido de find_next (primeira reconciliação pending, segunda complete). O caso find_stop usa avaliação deliberadamente inválida: Rust rejeita a confirmação sem observação suficiente, o chat termina sem sucesso e libera busy. Não é prova de recuperação geral de avaliador inválido ou de confirmação visual de stop.

A prova cobre sete propostas,13 avaliações,13 tentativas manuais de zoom bloqueadas, eventos de comando/verificação/conclusão, zero uso do executor genérico, pin/unpin balanceados e zero clipboard/arquivos/diálogos OS. Eventos emitidos não comprovam painel renderizado. Não há qualidade de modelo real, inferência instalada, assinatura ou outro SO atestados.

## Retomada

8.2 permanece aberta para abas/transição de escopo, fechamento/cancelamento e destinos/entregas reais de arquivo/PDF/clipboard/share, guardas de2.6 e tratamento integrado dos demais resultados. Stop permanece não observável por esse serviço textual; sua verificação/recuperação precisa de evidência adequada, sem falso sucesso. UI renderizada completa, journal, cenários de crash/intervenção e avaliações reais continuam nas respectivas tarefas7–10. Não repetir a primeira ligação chat/runtime ou o orçamento nativo como se ainda faltassem. Mantidos18/55,10/40/13 e aceite `not-attested`.
