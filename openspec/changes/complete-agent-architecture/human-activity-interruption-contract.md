# Atividade nativa e cancelamento de planejamento comum — 7.1 parcial

## Falhas reproduzidas

O escopo beginAgentTabAction suprimia todo registro de entrada enquanto a execução estivesse em andamento. Um before-input-event keyDown nativo também desaparecia, inclusive em escopos aninhados. No Electron atual/macOS, o teclado CDP contorna esse evento; o mouse CDP emite before-mouse-event. O ensaio nativo usa os caminhos públicos reais para distinguir esses comportamentos, sem deduzir origem por isTrusted (CDP também produz eventos trusted).

O polling de invalidação do planejamento só existia quando uma imagem de recuperação estava em trânsito. No caminho textual comum, uma nova atividade podia ficar esperando o provider até sua resposta/prazo, embora o resultado fosse descartado depois. O ensaio do App com provider loopback bloqueado reproduziu a falta de cancelamento após entrada nativa registrada.

Os dois relatórios `*-old-compiled` são reproduções sobre os compilados exatos do selo `app-delivery-crash`. Os fontes do checkout já estavam editados; seus hashes no freeze são apenas o estado de trabalho, não uma alegação de correspondência desses fontes com o compilado anterior. As primeiras tentativas do harness esperavam que sendInputEvent chegasse ao DOM; isso não ocorreu nesse ambiente. Elas não provam defeito de retomada e são mantidas como diagnóstico, sem substituir a reprodução posterior do contador/stream.

## Correções

O host conserva keyDown nativo mesmo com agentActionDepth positivo; keyUp não incrementa atividade. O guarda de mouse permanece, pois eventos CDP próprios passam pelo mesmo hook. Não se afirma resolver a distinção de mouse físico concorrente dentro da ação: isso continua aberto em7.1.

O runtime observa a sequência de atividade durante todo planejamento que possua esse observador, além do caso visual existente. Atividade nova ou escopo inválido aborta a solicitação usando o SDK e seu recibo Rust de cancelamento. O loop reobserva a mesma tarefa após a janela de quietude, registra a origem conhecida/unknown e aplica avaliações atuais antes de decidir outra ação. Não descarta por ID uma ação que nunca foi entregue nem reinicia orçamento. Leituras/validação visual completas continuam limitadas ao caminho visual; o polling comum só consulta atividade/escopo. Preparação síncrona das capacidades nativas ocorre antes de instalar listeners/intervalo para não deixar watchers vivos se ela falhar.

## Prova e limites

Três testes novos: teclado nativo em escopos aninhados com cleanup idempotente e keyUp ignorado; cancelamento do planejamento textual em atividade human e unknown, seguido de observação da mesma tarefa sem executar proposta antiga.

`smoke_human_activity_main.cjs` inicia App/main/chat/preload/React/runtime/Rust/SQLite reais num perfil temporário. Dois modos:

- native-keyboard: abre escopos de ação sintéticos pelo helper real; envia teclado e mouse via CDP e verifica que não são contados como humano; injeta teclado nativo por sendInputEvent e exige incremento humano mesmo dentro desses escopos. Não é uma ação real do agente nessa variante.
- planning: inicia a tarefa pela entrada real de chat; segura a primeira resposta do planner; injeta keyDown/keyUp nativos; exige encerramento do stream anterior, pausa/reobservação da mesma tarefa e nova decisão. Só a segunda decisão é respondida com clique. O servidor observa um único efeito trusted e o checkpoint final exige ACK durável do renderer. Orçamento de ação aumenta de0 para1 e planejamento aumenta sem reset ou alteração dos limites. A tecla nativa não é apresentada como quem concluiu o objetivo; o efeito final é do agente.

Os modelos/avaliações são fixtures loopback; foco, flags contra oclusão e a injeção de teclado são condições explícitas do ensaio. Não há usuário OS manual, inferência real, aceitação de input em todas as plataformas ou garantia de causalidade de mudanças simultâneas. O inspector é desconectado antes do shutdown normal; uma tentativa intermediária esqueceu isso e ficou esperando o debugger, embora a reconciliação já tivesse passado. Esse resultado intermediário não é prova final.

Restam em7.1 a distinção/proveniência de mouse concorrente, a matriz integral de intervenção durante ação/avaliação e perda/disputa de foco. Não há fechamento dessa tarefa ou promoção de origens. Mantêm-se26/55 concluídas,29 abertas,14implementadas/36parciais/13sem prova,124cenários/63origens e aceite not-attested. Modelos, specs,55 descrições/checkmarks, flags do produto, limites, contas, downloads, commit e publicação não mudam.
