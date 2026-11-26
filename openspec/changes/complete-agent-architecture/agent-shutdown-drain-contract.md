# Drenagem de tarefas antes do shutdown — 8.2/7.1/4.7 parciais

## Invariante implementada

O shutdown de produção envolve a desmontagem existente numa barreira compartilhada com a entrada de chat. A barreira registra apenas callbacks e promessas de limpeza, sem objetivo, segredo, URL ou conteúdo. Antes de descarregar modelos ou encerrar o sidecar, solicita cancelamento de todo trabalho registrado e aguarda a conclusão do finally do chat. Novos pedidos e orientação não são admitidos durante drenagem/desmontagem. Classificação, prontidão e resposta tardias do chat direto não podem iniciar inferência/fallback nem anunciar sucesso depois do cancelamento. A entrada é registrada antes dos hooks de startup; falhas de startup/cleanup liberam o registro por finally. Liberação é idempotente.

A espera padrão é5s, com intervalo de configuração interno finito até30s. Callback de cancelamento falho não impede cancelar os demais. Timeout recusa a desmontagem: não transforma tarefa pendente em terminada nem força teardown. A falha chega ao ShutdownCoordinator existente, que permite retry e aos handlers que já tratam falha/restauração de janela. A barreira libera a admissão ao sair, inclusive após falha de flush/desmontagem; tarefa antiga ainda busy impede execução concorrente. Não há log de texto de callback.

## Prova e limites

Testes exercitam cancelamento→limpeza→desmontagem, recusa de entrada durante toda desmontagem, timeout sem teardown, retry após limpeza, callback falho, erro de teardown, startup falho e integração com handleChatInput enquanto classificação está pendente. O smoke Electron/Rust de última aba acrescenta shutdown-during-preparation: a drenagem cancela a tarefa de produção, a origem permanece viva, não há handover nem fechamento, e o callback de desmontagem só é atingido depois de busy=false. As outras oito variantes mantêm seus resultados.

O callback de desmontagem desse smoke é controlado; ele não executa app.quit, o shutdown completo do app nem pacote instalado. Modelos/consentimento são fixtures. O relatório próprio registra essas limitações e não renova os relatórios anteriores.

## Trabalho obrigatório seguinte

Esta é a base de encerramento de tarefas comuns, não a conclusão de close-window. A ação terminal autorizada precisa de observação nativa sem página inventada, resultado Rust correlacionado e proteção limitada da reconciliação antes do shutdown. A barreira atual cancela todas as tarefas; ainda não há dispensa/latch para a ação que fecha a própria última janela. Não oferecer close-window ao planejador por esta implementação, nem alterar preferência para new-tab.

Também permanecem resultado/persistência sanitizada normal, privado somente em memória, beforeunload OS real, erros de persistência de sessão e corridas de quit/cancelamento. Journal completo e retomada após crash seguem7.3–7.5. Nenhuma tarefa consolidada/origem é promovida:18/55,37 abertas,10/40/13 e aceite not-attested.
