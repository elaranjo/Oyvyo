# Cancelamento do agente com seletor nativo de PDF pendente

Incremento de prova parcial de8.2/9.3, sem alteração do produto. Mantidos33/55 tarefas,22 abertas;21 origens implementadas/29 parciais/13 sem prova e not-attested. O ensaio entra por handleChatInput real e atravessa runtime/serviço compartilhado/Rust/Chromium/persistência; não entra pelo campo renderizado da UI. Planejador, julgamentos e decisão de permissão são fixtures; o seletor do macOS e o input CUA são reais.

## Rodada qualificadora

trial-3 é a única rodada qualificadora do teste completo. CUA observou o seletor Salvar como PDF com pasta temporária isolada e nome selected.pdf. Só depois dessa observação foi acionado abortCurrentChat da mesma janela. O chat retornou cancelado em7ms, liberou busy e controle do agente e conservou o status Rust Cancelled. Nenhuma avaliação pós-ação ou conclusão bem-sucedida foi aceita. O período observado é uma amostra, não uma baseline de latência.

O seletor continuou aberto após o retorno. O slot nativo permaneceu pendente, e uma tentativa de exportação substituta retornou erro sem abrir outro diálogo. Após ler o recibo de cancelamento, CUA clicou Save no seletor real. A resposta nativa, com o destino canônico correto, foi devolvida sem interceptação ao serviço de produção. O serviço encerrou o owner pendente e recusou a operação obsoleta: zero printToPDF, nenhum destino criado, um único planejamento e uma única decisão de permissão. A tarefa Rust permaneceu Cancelled. Sidecar/manager foram encerrados, processo saiu zero e o pai removeu o perfil depois de verificar ausência de handles.

O defaultPath foi direcionado pela fixture à pasta própria do ensaio, sem substituir o seletor ou decidir em nome do usuário. A escolha de Save foi input nativo automatizado CUA, não ação manual do usuário. Não há inferência real ou prova de pacote instalado/assinado, outros formatos/plataformas, confirmação visual da conversa ou matriz integral de9.3.

## Rodadas excluídas e preparação

trial-1 declarou passed no relatório original, mas a revisão o rejeitou como prova de seleção tardia: expectedPathSelected=false e uma asserção dentro do wrapper interceptou a resposta antes do serviço. Confirma cancelamento/pending observados, não rejeição produtiva da resposta nativa. Código anterior preservado em before-canonical-selection-check; trial-1-review.json registra essa adjudicação sem reescrever o relatório original.

Em trial-2, o seletor retornou antes do gatilho de cancelamento, com nome Native fixture.pdf. O produto chegou a exportar um PDF público, portanto a rodada não prova cancelamento e terminou com erro do instrumento. Nenhum clique de seleção é atribuído ao CUA nessa rodada; a causa da resposta antecipada não foi identificada. O PDF exclusivo em Documentos foi identificado pelo texto público duplicado, movido para trial-2/unexpected-public-fixture.pdf e sua localização original deixou de existir. O perfil temporário foi removido após o processo terminar e a verificação de handles. O registro review.json conserva os fatos e o hash. Nada dessa rodada é contado como aceite ou como falha de cancelamento do produto, pois não houve cancelamento anterior à entrega.

Após o exit final, uma consulta CUA abriu a janela padrão auxiliar do Electron. Foi solicitado encerramento pelo CUA e depois terminado somente seu PID identificado, sem reabrir a aplicação para conferir. A ausência do processo foi verificada por inventário do SO.

## Rastreabilidade e limites

Evidências em docs/evidence/complete-agent-architecture/agent-native-dialog-cancel/validation.json, trial-3/results.json, picker-settled.json, task-cancelled-ready-for-cua.json e cua-selection-receipt.json. Os89 sujeitos compilados permaneceram idênticos à baseline native-share-dispatch-guard; não há novo build ou modificação de runtime, modelos, configurações do produto ou conta externa. Testes completos4746/235 e Rust598/9ignorados são herdados da baseline correspondente, com hashes e origem explícitos; a auditoria de rastreabilidade atual foi executada novamente.

Esta prova cobre a seleção tardia de um PDF após cancelar a tarefa e a exclusão concorrente do slot, não todos os critérios de8.2. Clipboard real, matriz completa de ferramentas/UI/qualidade e os gates externos continuam pendentes. A decisão de expectativa tipada permanece aberta e Qwen0.5B preservado.
