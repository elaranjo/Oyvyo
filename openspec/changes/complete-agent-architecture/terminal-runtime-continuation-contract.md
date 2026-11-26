# Continuação terminal pelo runtime em contexto físico novo — 7.1/7.4/8.2 parciais

## Objetivo e checkpoint da sessão

BrowserTaskOptions aceita resumeTerminal com o pacote negociado de vínculo e um TerminalContinuationContext do host. O contexto fechado contém schemaVersion, taskId, objectiveRevision, objetivo e estratégia sanitizados, cada texto limitado a16KiB. Não contém aprovação, credencial, página, screenshot ou referência executável de entrada privada. Pacote e contexto são copiados antes de callbacks assíncronos; alteração posterior do objeto do caller não substitui a tarefa ou estratégia em uso.

O runtime produz esse contexto a partir de currentObjective/strategy no callback terminal, retirando referências privadas aposentadas. O finalizador real do chat o valida contra tarefa/revisão, copia e encaminha como quarto argumento ao destino de entrega, separadamente do recibo mínimo. O contexto não entra no worker/journal. Se inválido ou grande demais, o host conserva a finalização do recibo e encaminha contexto ausente; a continuação exige um contexto válido e não inventa/trunca objetivo. Isso ainda não fornece store durável ou restauração da tarefa após crash.

## Vínculo e observação

A variante é distinta da retomada comum. Exige perfil/janela/aba de destino exatamente iguais ao pacote, contexto da tarefa/revisão original e callback isTerminalContinuationCurrent do host. Callback e BrowserManager validam o contexto atual antes/depois do vínculo e antes/depois da primeira observação. O callback é uma fronteira de confiança: o host deve conferir referências físicas, registro/lifecycle, perfil/partição, autorização e concorrência. Um booleano de fixture não comprova a seleção autorizada de destino pelo produto.

Não há classifyInstruction, agent_start, extensão de orçamento ou reaproveitamento de privateInputs da view destruída. O orçamento vem do recibo Rust, a geração começa acima do piso histórico e a estratégia só é enviada depois da primeira observação aceita. Interação durante essa aquisição aguarda quietude sem enviar pause pela barreira terminal. Objetivo/estratégia de continuação não são substituídos pela palavra Continuar. Rejeição antes de vincular não cancela a tarefa suspensa; perda de contexto/cancelamento após assumir o vínculo impede planejamento e encerra com segurança a execução assumida.

## Capacidade antes do efeito

ChatRuntime oferece assertTerminalResultCapacity. O main liga esse callback à inbox compartilhada, sem ligar publicação/descoberta terminal. O host chama a guarda antes da preparação no journal e novamente após a espera da gravação, antes da selagem/proteção e do retorno que permite o pedido físico. Capacidade revogada nessa espera impede o efeito; um prepared eventualmente gravado conserva resultado desconhecido e não autoriza replay. O componente inbox continua responsável por retenção/limites e validação de publicação. A prova nativa confirma duas consultas antes de destruir a origem, usando callback de capacidade controlado; não é prova do bootstrap real sob inbox cheia.

## Provas

Testes do runtime cobrem continuação válida, alteração do checkpoint durante await, destino/tarefa/revisão errados, referência privada antiga, retomadas misturadas, cancelamento e perda do dono. Nenhum caso inválido anterior ao vínculo começa/cancela a tarefa original ou planeja; a variante válida observa antes de estratégia e planejamento, sem execução de comando.

smoke_terminal_runtime_continuation.cjs reutiliza o harness do finalizador em modo explícito para duas variantes: pending e uncertain. A entrada inicial é o chat real; coordenadores reais fecham a janela, Rust avalia e suspende, journal confirma e o host entrega contexto sanitizado a um sink controlado. A fixture cria outra janela/aba normal do mesmo perfil, conecta BrowserManager/CDP e chama o runtime real com esse contexto. Uma guarda de destino negativa não vincula/cancela a tarefa. Na tentativa válida, Rust/SDK exigem observação nova antes de planejamento; a tarefa conserva identidade e orçamento, a origem continua destruída e nenhum close é repetido. Planejador, consentimento, avaliação, seleção do destino e texto de ground truth são fixtures; não há atestado de qualidade real.

O relatório do modo de continuação não atribui a si testes privados/recibos adulterados executados apenas pelo modo de regressão. Os13 relatórios de regressão são próprios. Evidências e hashes do candidato ficam em docs/evidence/complete-agent-architecture/terminal-runtime-continuation/; audit anterior preservado contra terminal-task-continuation/validation.json.

## Restante e limites

Faltam store de contexto de sessão com lifecycle/retirada, seleção e autorização de destino pelo host, chamada protegida de chat/IPC/UI, correlação de resultado com a continuação e publicação no main. O main ainda não passa deliverTerminalResult; close-window padrão permanece indisponível. A capacidade já tem ligação no main, mas a descoberta não é liberada por esse callback isolado. Privado não pode herdar contexto de partição encerrada; o modo nativo novo só testa destinos normais.

Continuam journal/checkpoint operacional e restore de AgentTask após crash, isolamento privado integral, integração completa de renderer ausente/app.shutdown/quit/beforeunload OS, demais ferramentas/fronteiras e UI/trilha, avaliações com modelos reais e distribuição/desempenho nos três alvos. Mantidos18/55,37 abertas,124 cenários,63 origens,10/40/13 e aceite not-attested. Nenhuma tarefa/origem promovida; revisão de proposal/design/tasks continua sem aplicação.
