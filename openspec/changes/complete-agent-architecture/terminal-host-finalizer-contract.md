# Finalizador terminal do host e retry de recibos — 7.3–7.5/8.2 parciais

## Correlação e gate de entrega

O chat fornece o callback onTerminalWindowReconciled somente quando há journal.finalize e um deliverTerminalResult do host. A preparação aceita permanece como metadados sanitizados: sem URL, texto, ação livre ou erro do estado. O callback valida schema, tarefa/perfil/janela/aba/revisão/geração/fingerprint, ação, comando e stepCount contra essa preparação; confere posse do token, ausência de cancelamento/orientação e proteção vigente. Closed exige a janela e o WebContents originais destruídos, usando referências estáveis capturadas antes da destruição.

Depois da gravação confirmada, revalida o contexto antes de encaminhar somente o recibo ao destino de entrega e depois de seu retorno. Não lê after-page, não reativa renderer aposentado, não cria checkpoint na aba destruída e não entrega objetivo ou fonte brutos ao destino. Efeito/entrega continuam distintos conforme as decisões Rust.

O main compartilha o journal real, mas ainda não fornece deliverTerminalResult. A descoberta padrão close-window permanece bloqueada; callback e sink de teste não substituem UI/entrega durável, continuação ou aceite do lifecycle completo. A ligação condicional é parte da implementação real do host e é exercitada pelo smoke, sem sobrescrever o algoritmo do callback.

## Prazo do finalizador

A reconciliação cria um AbortSignal específico para a finalização, ligado ao cancelamento pai e invalidado ao terminar, falhar ou expirar a espera limitada. Gravação síncrona no worker não se torna cancelável. Um ACK tardio pode confirmar metadados históricos, mas o host revalida o sinal e não publica resultado depois da expiração/cancelamento. O destino de entrega também deve conferir o sinal imediatamente antes de publicar, inclusive depois de seus awaits, e revalidar perfil/destinatário atuais. A guarda posterior do host não desfaz publicação feita por um destino que ignore esse contrato. Isso é distinto de reverter o efeito físico ou alterar retroativamente um estado Completed já aceito no core.

## Recibos sem ACK e veto de teardown

AsyncTerminalTaskJournal guarda apenas contexto mínimo e recibo fechado até a confirmação. Retentativa do mesmo resultado compartilha a escrita em voo; resultado diferente para a mesma transação pendente é recusado. Falha preserva o recibo em memória e o prepared normal em disco. Uma nova preparação terminal na mesma partição é recusada enquanto houver resultado sem confirmação, sem afetar a observação ou as demais ferramentas do navegador.

retryFinalizations reenvia somente os metadados capturados, dentro de prazo finito, sem planner, modelo, ação física, nova preparação ou consentimento reutilizado. Após expirar, não começa o próximo recibo; escrita já enviada pode terminar e confirmar sua própria transação sem publicar entrega. runAfterDrain espera a fila, tenta esses recibos sob a quiescência existente e só chama teardown após confirmação de todos. Falha ou prazo vencido veta a callback. Uma fila vazia, arquivo legível ou core Completed isolado não bastam.

close também recusa resultados pendentes; um worker saudável continua disponível para retry após o veto, sem descartar dados privados antes de confirmar a finalização. Exclusão explícita de perfil aposenta seus recibos pendentes e impede reenvio/recriação do diretório. Não há reinício automático de worker que morreu após commit sem ACK.

## Privado

Recibos pendentes privados continuam somente em memória no host. Se a limpeza dona chegar enquanto sua finalização não foi confirmada, registra a intenção de limpeza e mantém o prepared. Depois do ACK, retira somente aquela transação e libera o gate de encerramento da partição. Finalização, retry e descarte privado não criam worker/arquivo nem transmitem conteúdo. Descarte explícito da partição/perfil continua a remover seu estado volátil.

## Provas e limites

Os23 testes do serviço incluem seis casos novos: falha/reparo e imutabilidade, retry pelo gate de shutdown, close vetado e recuperável, limpeza privada adiada, perfil excluído sem replay e prazo sem iniciar outra gravação. Os12 testes da reconciliação incluem dois casos novos de entrega tardia bloqueada por prazo/cancelamento. O conjunto focado serviço/reconciliação/chat tem53 testes.

smoke_terminal_host_finalizer.cjs usa chat/runtime/CDP/Rust/coordenadores, callback do host e AsyncTerminalTaskJournal reais, com planejador/avaliadores/consentimento e destino de entrega controlados. Treze variantes incluem normal/privado, pending/uncertain, parsing/fallback, falhas de preparação/finalização, negativa, cancelamento durante efeito/escrita final, recibo adulterado e falha do destino de entrega. Normal é relido por processo separado; privado é retirado pela limpeza dona e não cria arquivo. Leituras de página após destruição permanecem zero.

Falha final de gravação não retorna integração bem-sucedida e pode coexistir com core Completed. A prova repara o filesystem e usa runAfterDrain para reenviar apenas o recibo, sem novo planejamento/ação. Cancelamento durante escrita pode deixar reconciled em disco, mas não publica entrega. Falha do sink deixa recibo persistido e integração sem sucesso; publicação/ACK de UI e seu retry ainda precisam de contrato durável próprio, não são resolvidos pelo retry de filesystem.

Relatórios e hashes do candidato ficam em docs/evidence/complete-agent-architecture/terminal-host-finalizer/. Não há prova de destino renderizado, main.bootstrap/app.shutdown/quit real, continuação, restart/restauração de AgentTask, qualidade de modelo real, OS ou pacote instalado. O recibo em memória para retry não é o journal operacional completo de7.3; prepared durável após crash indica resultado desconhecido e não autoriza replay. Permanecem18/55,37 abertas,124 cenários,63 origens,10/40/13 e aceite not-attested; nenhuma tarefa/origem promovida.
