# Publicação terminal instalada e lifecycle real do App — 7/8/9 parciais

## Serviço de publicação e capacidade física são distintos

Main fornece deliverTerminalResult ao chat e encaminha o recibo à TerminalResultInbox compartilhada. A publicação conserva a verificação de commit/correlação, perfil/partição e sinal vigente antes/depois do await. Notifica apenas shells atuais daquele contexto; a história normal continua durável mesmo sem renderer destinatário vivo. O checkpoint de continuação permanece separado do recibo e só é capturado no store de sessão depois da entrega confirmada e das guardas do host.

ChatRuntime acrescenta terminalWindowCloseEnabled como capacidade explícita. Somente true, junto de journal.finalize e destino de entrega, instala onTerminalWindowReconciled no runtime. Instalar um serviço de leitura/publicação não concede a capacidade de destruir sua origem. Undefined/false, journal incompleto e ausência do destino mantêm a descoberta indisponível. Cinco testes entram pelo chat e verificam essas combinações. Não há toggle público de renderer, retorno ao loop antigo ou extensão implícita de autoridade.

O main instala terminalWindowCloseEnabled:false. Essa é a continuidade do gate anterior, agora separado da existência do serviço. Após fechar a última janela, window-all-closed inicia shutdown e encerra o sidecar/processo. O contexto de sessão não restaura AgentTask: liberar close-window para entregas pending/uncertain antes de completar recuperação operacional perderia a possibilidade de retomar a mesma tarefa após reinício. A habilitação final continua obrigatória junto à restauração e às provas completas; o escopo não foi reduzido a tarefas complete nem a recibos mínimos.

## Publicação pelo caminho real de chat

smoke_terminal_result_publication.cjs habilita a capacidade explicitamente no harness. Exercita chat/runtime, coordenadores físicos, Rust, worker/journal, inbox e store reais em seis variantes: normal, privado, pending, uncertain, cancelamento durante a escrita final e falha de leitura pela inbox. Modelos, aprovação, notificação destinatária e erro de leitura são controlados. O algoritmo publish não é substituído por sink sintético.

Normal publica somente depois do resultado confirmado no journal. Pending/uncertain conservam contexto retomável de sessão, sem concluir a tarefa. Privado publica em memória e é retirado pelo encerramento da partição depois da limpeza dona, sem criar arquivo normal. Cancelamento pode deixar recibo histórico durável, mas não chama publicação nem captura contexto; falha de leitura do recibo impede notificação/integração bem-sucedida. Não se trata o estado core Completed ou bytes legíveis como confirmação de entrega. Não há after-page inventado.

## Prova do App de checkout e encerramento manual

smoke_terminal_main_lifecycle.cjs inicia dist/electron-main.js em Electron real, diretório de trabalho e userData temporários, proxy/DNS restritos pela fixture e sem substituir bootstrap/serviços. Confere a React App renderizada, bridge sandboxed createTab, APIs de resultados/continuação, sidecar pronto e seu PID como filho do main. Payload com seletor extra é recusado.

O processo de teste grava um recibo histórico sintético aceito no journal do perfil isolado. O main/worker o consulta pelo IPC real, sem inventar contexto de continuação. O teste abre o painel real pelo botão da App, observa o cartão, registra leitura pelo componente e confere ACK persistido e goal/taskStatus históricos inalterados. A captura do renderer da App foi inspecionada; não comprova toda a superfície WebContentsView ou ação real de agente.

A ação manual closeWindow passa pelo coordenador real da última janela, main.shutdown e shutdownResources. O processo sai com código0, o sidecar observado termina e o diagnóstico registra session-end. Uma nova leitura do journal após a saída conserva o ACK. Não há tarefa agêntica em voo nesse fechamento. Não é quit durante reconciliação terminal, teste de falha de teardown, diálogo OS de beforeunload, restauração de AgentTask, pacote instalado/assinado ou inferência real. A restrição de rede é configuração da fixture, não um atestado independente de isolamento de rede.

## Evidência e restante

Relatórios e hashes do candidato em docs/evidence/complete-agent-architecture/terminal-result-publication/ preservam o audit anterior contra terminal-session-continuation/validation.json. As provas de publicação, App/histórico/fechamento manual e componentes anteriores são separadas; não são apresentadas como um único E2E de ação terminal no App.

Restam journal operacional/restauração explícita de AgentTask após crash, habilitação final do gate, ação terminal pelo App durante shutdown/quit com renderer ausente, veto/falha/retry de teardown e beforeunload OS real; isolamento privado integral, ferramentas/fronteiras e UI/trilha restantes, avaliações reais, distribuição e desempenho nos três alvos. Permanecem18/55,37 abertas,124 cenários,63 origens,10/40/13 e aceite not-attested. Nenhuma tarefa/origem promovida; revisão de proposal/design/tasks continua sem aplicação.
