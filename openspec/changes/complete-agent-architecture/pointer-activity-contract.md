# Expectativa por despacho de ponteiro — 7.1 parcial

## Problema e implementação

O guard de agentActionDepth suprimia todos os eventos de mouse durante a ação, incluindo entrada concorrente. O ensaio old-compiled-confirmed reproduziu o problema no App real: um mouseDown nativo dentro de escopos aninhados não incrementou o contador. O compilado anterior é identificado independentemente dos fontes já editados. O probe original foi preservado em `old-compiled-confirmed/probe.cjs`, com hash idêntico ao freeze, antes da consolidação no harness canônico.

`agent_pointer_input.ts` guarda uma expectativa efêmera por WebContents para uma chamada Input.dispatchMouseEvent de mousePressed/mouseWheel. Ela compara tipo, coordenadas exatas e botão quando aplicável, consome no máximo uma vez e impede dispatches sobrepostos enquanto a expectativa está ativa. Não usa arredondamento: o ensaio Electron preservou valores fracionários. Sem segredo, autorização, conteúdo de página ou persistência; WeakMap limitado a uma entrada por WebContents, sem timer retido. Expira em um segundo e é retirada no finally da chamada; cleanup antigo não apaga substituta.

O adaptador arma essa expectativa tanto no proxy Input direto quanto no transporte capturado. Sucesso/falha retiram a expectativa. Retarget/detach e invalidação do documento limpam-na; did-start-navigation do host também a limpa antes de reusar o contexto. Input direto passa a recusar ACK de um documento diferente, além das verificações existentes do transporte capturado.

O hook nativo ignora somente o evento correspondente à expectativa corrente. Eventos adicionais, fora dela ou tardios são registrados. Durante a ação ou com envio ainda pendente, sua origem é unknown, preservando a distinção em relação a evidência humana; fora desse contexto mantém a classificação nativa existente. O teclado nativo permanece observado. O guard amplo de navegação não foi transformado em autorização ou fonte de causalidade.

## Provas

14 casos novos do registro e quatro do adaptador verificam consumo único, evento excedente, WebContents errado, tipo/coordenada/botão distintos, valores fracionários, expiração sem timer, cleanup antigo, sobreposição recusada, input não elegível, falha de transporte e troca de documento nos caminhos direto/capturado. O teste do host agora exige que mouse não marcado permaneça visível como unknown dentro da ação.

O harness `smoke_human_activity_main.cjs` foi estendido, preservando seus modos de teclado/planejamento e acrescentando native-pointer/pointer-planning. Usa o adaptador real para as entradas próprias, em vez de supor que um escopo amplo distingue a origem. Os modos com escopos aninhados são fixtures explícitas, não execução de uma tarefa do agente. Os modos de planejamento entram pelo chat real e exercitam main/preload/React/runtime/SDK/Rust/SQLite: stream antigo fechado, observação nova, mesma tarefa, orçamento acumulado e um único clique da decisão nova. O contador final de atividade fica igual ao da intervenção, comprovando que esse clique próprio não adicionou uma intervenção fictícia.

A tentativa inicial de probe teve erro de sintaxe numa expressão de inspector, preservado como diagnóstico. O experimento exploratório de wheel em uma janela isolada não retornou ACK e foi encerrado explicitamente; ele não comprova wheel nativo. A prova nativa final é de press/release com coordenadas fracionárias e entrada extra. Wheel tem cobertura de contrato/unitária, não aceitação física neste incremento.

## Limites mantidos

Uma expectativa de evento não é prova criptográfica de origem. Entrada genuína com os mesmos campos durante o envio pode ser indistinguível do evento esperado; eventos excedentes são conservadoramente unknown. Não se afirma ausência universal de perda de mouse, causalidade humana, foco OS manual ou funcionamento de todos os gestos/transportes/plataformas. Eventos que chegam depois do ACK/expiração não ganham proveniência por um lease antigo. Caminhos CDP não instrumentados não são presumidos como entrada própria.

O envio nativo é injetado por sendInputEvent, com foco/oclusão controlados; modelos e avaliações são fixtures loopback. Restam7.1: matriz de interferência durante mutação/avaliação, ambiguidade de origem/gestos concorrentes, suspensão da sequência já iniciada e disputa de foco. Detecção não é conclusão desse contrato integral.26/55 tarefas concluídas,29 abertas;14 implementadas/36 parciais/13 sem prova;124cenários/63origens e not-attested preservados. Nenhuma spec, descrição/checkmark, modelo, flag de produção, limite operacional, conta, download, commit ou publicação muda.
