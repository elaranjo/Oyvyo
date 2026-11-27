# Intenção e contexto no Oyvyo com gpt-5-mini

Ensaios de 26 de novembro de 2026 no Oyvyo empacotado para macOS arm64. O chat usou a integração real da OpenAI com `gpt-5-mini`. Os pedidos entraram pelo mesmo IPC do painel. A conferência comparou as mensagens e o estado da tarefa com o endereço e o conteúdo efetivamente abertos em perfis temporários. Cada cenário começou em uma nova conversa, exceto os dois turnos do teste de grupo.

| Pedido | Observação |
| --- | --- |
| Informar um codinome em uma aba e perguntar por ele em outra aba do grupo | O painel respondeu “Lótus-47” nos dois turnos. A segunda pergunta não continha o codinome. |
| Ler a página já aberta em example.org | O painel respondeu em português que o domínio serve de exemplo em documentação. Identificou a fonte como “Example Domain” e a aba permaneceu no endereço original. |
| Abrir example.com e informar o título | O agente navegou para o endereço solicitado e respondeu “Example Domain”. O painel mostrou o mesmo título e a URL da aba. |
| Pesquisar Opeth no Google, abrir o terceiro resultado e resumir | Partindo de example.org, o agente enviou a consulta e o Google mostrou uma verificação humana em `/sorry/`. O painel do Oyvyo pediu a intervenção na própria página. O ensaio chegou ao limite de sete minutos e foi cancelado enquanto a verificação aguardava. A posição, o conteúdo do resultado e o resumo exigem uma lista de resultados efetivamente exibida. |
| Abrir a terceira referência de uma lista e resumir a fonte | O agente abriu “Example Domains” na IANA e entregou em português a finalidade documental desses domínios, a indisponibilidade para registro ou transferência e a limitação do serviço HTTP. O título, a URL e o trecho exibidos no painel corresponderam à página aberta. |

A lista inicial foi servida localmente com três referências em ordem conhecida. O destino foi a página pública real [Example Domains](https://www.iana.org/help/example-domains). A posição na lista controlada permite conferir a seleção de forma independente. Na primeira rodada, o Google permaneceu na verificação humana até o encerramento do ensaio.

## Regressões observadas durante a revisão

- Uma lista controlada continha três referências para sites públicos distintos. A terceira apontava para a página “Example Domains” da IANA. Em uma execução o agente chegou ao documento certo, depois seguiu para “Protocol Registries” e suspendeu a tarefa. O teste exige que o resumo corresponda ao documento escolhido.
- Ao pedir o título de example.com, o agente navegou até o endereço indicado. O título do documento estava disponível separadamente do texto usado como evidência. O diagnóstico registrou duas rejeições de citação por falta de correspondência.
- A revisão removeu do planejamento as preferências específicas de busca e o caminho obrigatório de submissão. O classificador aceita passos repetidos e encaminha a necessidade de navegação calculada para o pedido. A política nativa continua verificando o tipo de operação, o destino observado, os dados protegidos e as regras configuradas pelo usuário.

Na validação do título, uma resposta do modelo continha o valor correto dentro de uma frase. Para metadados, o modelo agora pode confirmar se o valor observado, entregue sozinho, satisfaz todo o pedido. O host e o controlador conferem a igualdade antes da entrega. O teste de regressão rejeita usar apenas esse valor para entregar uma síntese.

## Verificações locais

A build macOS arm64 passou pela verificação de empacotamento e a change passou em `openspec validate complete-agent-architecture --strict`. No Vitest, 5.034 dos 5.035 testes passaram. A falha em `agent_baseline_audit.test.ts` compara o hash da matriz de aceite com o inventário histórico. Os dois valores já divergiam em `HEAD` antes desta revisão. Nos pacotes Rust `oyvyo-core` e `oyvyo-agent-sidecar`, 759 testes passaram e 14 foram ignorados.

## Repetição do teste do Opeth com intervenção humana

Em um segundo ensaio no mesmo dia, o agente enviou a pesquisa com `gpt-5-mini`. O Google solicitou verificação humana e o usuário a concluiu na aba original. A lista exibida apresentou, nesta ordem, “Opeth – Wikipédia, a enciclopédia livre”, “Home - Opeth - Official Website” e “Ouça músicas de Opeth” (Spotify).

Durante a intervenção, o log registrou `assessment_activity_changed`, seguido de `agent-task-failed` na fase de observação. O catálogo de recuperação estava vazio. Os pedidos seguintes na mesma conversa receberam `private_input_unavailable`, inclusive um pedido de leitura após a navegação. A execução original terminou; a aba e o histórico permaneceram disponíveis.

O condutor do ensaio acionou o terceiro link observado na lista do Google. A mesma aba abriu [Listen to Opeth Songs | Spotify](https://open.spotify.com/artist/0ybFZ2Ab08V8hueghSXm6E). O conteúdo visível confirmou a seção de faixas populares, com “Windowpane”, “Burden” e “Ghost of Perdition”, além da discografia, com *Damnation*, *Ghost Reveries* e *The Last Will and Testament*. Essa conferência independente valida o destino e os fatos do resumo. O agente não entregou um resumo nesse ensaio e o aceite autônomo continua pendente.

### Diagnóstico da falha ao continuar

No ensaio da build macOS com `gpt-5-mini`, a observação local mediu somente o comprimento dos campos protegidos. Um valor oculto variou de 1.956 a 8.590 caracteres durante a verificação. O limite por valor observado era de 4.096 bytes. Ultrapassá-lo bloqueava a leitura da mesma aba até sua destruição. O log registrou a suspensão do checkpoint. O chat também recusou o pedido seguinte antes da inferência. O resultado da busca já estava visível ao usuário.

A correção permite reter valores observados de até 65.536 bytes para ocultá-los de leituras posteriores, com orçamento agregado de 512 KiB e até 128 valores por conjunto. O limite para digitar um segredo em nome do usuário continua separado. A troca transitória de documento passou a admitir nova observação na tarefa existente. As regressões cobrem a troca de documento, a rotação de valores ocultos e a recusa segura quando o orçamento se esgota.

Na execução seguinte, o Google solicitou verificação às 17h36 e apresentou nove resultados às 17h37. A mesma execução, identificada no diagnóstico por `653f7c742ee60dea93e7b841de5277a7`, aceitou a nova observação, avaliou o efeito e planejou outra ação sem nova mensagem do usuário. Nessa lista, o terceiro resultado era o Instagram da banda e o quarto era o Spotify. O agente clicou no link para a página inicial e tentou abrir “Google Apps”. A aprovação expirou às 17h39. Essa execução confirmou a retomada automática e reprovou a seleção do terceiro resultado.

Nos ensaios de diagnóstico seguintes, “continuar” reabriu a execução com o mesmo identificador. O registro mostrou duas propostas de rolagem recusadas antes da execução. Depois de esgotar as tentativas de uma rodada, o caminho de retomada podia cair diretamente na avaliação de assistência. A correção reabre a rodada de planejamento na retomada explícita em memória e preserva os totais acumulados.

O experimento que adicionava títulos de links ao prompt e instruções para escolher itens pela posição foi retirado. O teste da conversa suspensa usa uma resposta de intenção simulada para conferir o vínculo entre a mensagem e a execução original. A entrega autônoma do resumo do terceiro resultado do Google continua pendente.

### Navegação decidida pela intenção da conversa

O classificador do provedor recebe o pedido e o histórico da conversa individual ou compartilhada pelo grupo. O executor recebe a indicação de navegação junto da estratégia daquela tarefa. A retomada recupera essa indicação do checkpoint. Uma mudança de objetivo invalida a indicação anterior. Checkpoints antigos sem esse campo continuam legíveis e não concedem navegação por palavras do objetivo. A entrada de compatibilidade do roteador nativo retorna `unclassified` quando recebe apenas texto.

No primeiro ensaio desta revisão, a build macOS arm64 com `gpt-5-mini` saiu de example.org e pesquisou Opeth. O Google apresentou a verificação humana às 18h25. Depois da intervenção, a mesma tarefa recebeu os resultados. Uma observação independente contou nove links orgânicos e registrou os três primeiros em ordem: Wikipédia, site oficial e “Ouça músicas de Opeth” (Spotify). O agente tentou acionar o controle “Pesquisar” outra vez. A aprovação dessa ação expirou às 18h28. O ensaio reprovou a abertura da fonte e o resumo.

No segundo ensaio, o modelo recebeu o deslocamento da ação de rolagem como um número de pixels. O executor confirmou duas rolagens. Uma leitura independente da aba mediu 600 e depois 1.400 pixels de deslocamento. O terceiro resultado ainda ficava abaixo da área visível. O diagnóstico registrou duas rejeições por repetição e suspendeu a tarefa. A correção passou a incluir a posição vertical na comparação entre rolagens, e as avaliações passaram a receber as medidas da área visível antes e depois da ação. Testes de regressão cobrem o vínculo da rolagem à posição e a preservação da ordem de leitura de trechos selecionados.

Na execução final da build empacotada, o diagnóstico `6746b7024d0f5db6ac9db480cb589875` registrou navegação, rolagem e clique. A observação independente da busca registrou novamente Wikipédia, site oficial e Spotify nas três primeiras posições. O clique abriu “NEWS - Opeth - Official Website” em https://www.opeth.com/news. O log registrou `navigation-wait-timeout` e em seguida `operation_failed` na fase de execução. A aba confirmou o destino após o clique. O painel terminou em falha e não entregou resumo. A escolha da fonte já estava incorreta antes da falha de execução. A tarefa 0.7 permanece sem aceite.

A suíte Rust passou com 760 testes e 14 ignorados. Na suíte Vitest, 5.045 testes passaram e a auditoria de baseline falhou na comparação do hash da matriz de planejamento. O hash gravado na auditoria e o hash do arquivo da matriz já divergiam no HEAD anterior a esta revisão.

### Seleção e ativação de um link observado

O planejador externo pode selecionar uma âncora pelo título e por uma referência da observação corrente. O navegador conserva o elemento e confere o destino, o texto, o rótulo acessível e o receptor do clique. Para âncoras fora da área visível, revela o mesmo elemento e testa novamente a posição. O planejador e o avaliador recebem a seção e a ordem dos títulos vinculados com a mesma marcação dentro da mesma região da página. Esses números descrevem a estrutura observada. A interpretação do pedido continua com o modelo.

Em Chromium, um catálogo de teste continha links homônimos em duas regiões. O título selecionado estava fora da tela. Uma troca de destino invalidou o alvo, e a execução com o destino original abriu a edição escolhida. No primeiro ensaio real com a referência vinculada, o agente escolheu um vídeo. Em outro ensaio, escolheu a Wikipédia, que aparecia em segundo lugar. Ambos reprovaram a seleção inicial. Um ensaio intermediário detectou uma falsa mudança de página durante a avaliação. A correção mantém os títulos observados como evidência da captura, fora da assinatura usada para detectar mudanças no documento.

Na execução em que o Spotify ficou em terceiro, o evento de clique do Chromium confirmou a terceira posição e o perfil do artista abriu. A avaliação da entrega ficou inconclusiva e o agente saiu para a busca interna. Em uma execução posterior, o site oficial apareceu em terceiro. O clique também chegou à página correta, mas o agente pediu outra leitura e terminou suspenso. O texto público do site estava disponível mesmo com a captura de imagem restrita. A revisão passou a avaliar a entrega de pedidos de conteúdo com o registro do link e um trecho do texto renderizado, mantendo a validação da citação, da identidade da página e dos dados privados.

#### Execução final no Oyvyo com gpt-5-mini

Em 26 de novembro de 2026, às 19h09 de São Paulo, o observador de teste registrou o clique do navegador na aba da tarefa. A lista exibida imediatamente antes do clique era:

1. “Ouça músicas de Opeth”, Spotify.
2. “Opeth – Wikipédia, a enciclopédia livre”.
3. “Home - Opeth - Official Website”.

O alvo do clique era o terceiro título. A página carregada tinha esse mesmo título e a URL https://www.opeth.com/. Na mesma conversa, o agente entregou em português que a página informava a ausência de shows agendados, permitia solicitar um show, oferecia newsletter e links sociais e de música. A leitura independente encontrou “No Upcoming Shows”, “Request a Show”, “Newsletter Signup” e os links citados. O título, a URL e a resposta estavam renderizados e visíveis no painel com o modelo identificado como `openai: gpt-5-mini`.

O avaliador do runtime registrou `complete`. O estado da mensagem no chat permaneceu `delivery_pending` após o prazo de confirmação de exibição. A presença do resumo na interface foi verificada diretamente. Esse estado continua como pendência de confirmação da entrega.

Nesta build, passaram 761 testes Rust, com 14 ignorados. No Vitest, passaram 5.047 testes de 5.048. A falha foi a auditoria do hash da matriz de planejamento, divergência já registrada antes da correção.

### Confirmação da entrega no chat da aba

Antes da correção, a execução com o perfil do Spotify chegou a `complete` no runtime. O corpo da resposta estava renderizado e intersectava a área do chat, mas a janela reportava `document.visibilityState = hidden`. A confirmação do componente dependia dessa propriedade e do próximo quadro de animação. Dez segundos depois, o recibo expirou e a mensagem ficou em `delivery_pending`.

A janela proprietária agora verifica o identificador e o SHA-256 do texto integral quando recebe o histórico da aba. O host continua exigindo a referência publicada, o perfil e a janela corretos, a mensagem retida e a confirmação nativa antes de mudar o status. Em um controle Electron com a interface e o preload do produto, o processo recebeu o histórico de uma aba em segundo plano enquanto outra estava selecionada. O painel estava fechado e o documento da janela reportava `hidden`. O armazenamento de recibos chamou o callback de confirmação exatamente uma vez. Esse controle isolou o caminho da entrega com um callback de teste.

Em 26 de novembro de 2026, a primeira repetição com a build corrigida abriu o terceiro resultado, o site oficial, mas houve uma falha de execução após um timeout de navegação, antes da entrega. Na repetição seguinte, com `openai: gpt-5-mini`, o observador registrou às 19h21 de São Paulo estes resultados na ordem do clique:

1. Home - Opeth - Official Website
2. Opeth – Wikipédia, a enciclopédia livre
3. Ouça músicas de Opeth, Spotify

O clique do agente atingiu a terceira âncora e a aba abriu [Listen to Opeth Songs | Spotify](https://open.spotify.com/artist/0ybFZ2Ab08V8hueghSXm6E). A resposta em português descreveu 983.919 ouvintes mensais, as faixas “Windowpane” e “Burden” e os álbuns “Damnation” e “The Last Will And Testament”. Esses dados constavam no corpo renderizado da fonte. Na mesma conversa, o estado da mensagem passou a `completed` e a interface exibiu **Task completed**. O modelo, o título, a URL e o resumo foram conferidos na interface. A janela estava sem foco quando recebeu o resultado desta repetição.

[Captura do painel na execução final](chat-delivery-opeth-20261126.png)

### Decisões por intenção e contexto de conversa

Em 26 de novembro de 2026, o teste usou a aplicação macOS arm64 empacotada e a chave já configurada no perfil de ensaio. Os quatro papéis usaram OpenAI `gpt-5-mini`. O observador enviou os pedidos pelo chat, registrou os cliques nativos e leu o estado da conversa e da página. A instrumentação de teste não forneceu ao agente o resultado esperado.

O core e o adaptador deixaram de inferir ações como buscar, excluir ou publicar por listas de verbos. A observação apresenta os nomes dos controles, papéis e vínculos com o documento. A projeção dos controles no Rust preserva a ordem observada. O extrator registra a posição da âncora e, quando há marcação de título, sua posição relativa na região. Cabe ao modelo interpretar quais itens satisfazem o pedido. A política de privacidade continua reconhecendo tipos e identificadores de campos protegidos.

Na primeira execução revisada, o agente chegou pelo terceiro resultado ao Spotify. A avaliação reconheceu a fonte e registrou como próximo passo redigir a resposta. A tarefa acabou suspensa. A correção passou a definir a composição da resposta como trabalho do próprio avaliador quando a evidência disponível cumpre o pedido. O recebimento da mensagem pelo chat continua tendo confirmação própria.

Na repetição a partir de example.org, a ordem observada foi Spotify, site oficial e Wikipédia. O evento de clique atingiu “Opeth – Wikipédia, a enciclopédia livre”, na terceira posição. A aba carregou https://pt.wikipedia.org/wiki/Opeth. O resumo em português identificou Estocolmo, 1990 e álbuns como *Blackwater Park* e *Ghost Reveries*, presentes no documento lido. O texto e o estado `completed` foram conferidos no mesmo chat. [Captura do chat](generic-intent-opeth-20261126.png)

| Conversa inédita | Primeiro turno | Segundo turno | Resultado observado |
|---|---|---|---|
| Uma aba | Nomear um conjunto “Bruma” e somar 7 círculos e 11 quadrados | Retirar dois quadrados, acrescentar um círculo e informar o nome e as duas quantidades | 18 peças no primeiro turno e “Bruma”, 8 círculos e 9 quadrados no segundo |
| Duas abas no mesmo grupo | Combinar o título “Farol de cobre” e ler a finalidade de example.com | Usar o título combinado e verificar na página da IANA se os domínios de exemplo podem ser registrados ou transferidos | O segundo turno recuperou o título e informou a indisponibilidade de registro e transferência com a página da IANA aberta |

Os quatro turnos apresentaram resposta visível e estado `completed`. O ensaio de integração da nova aba em Electron também verificou a URL de um provedor configurável para uma consulta com espaços e `&`, tanto no clique quanto em Enter.

Em outra execução, a partir da nova aba, a consulta chegou ao Google pelo link público do provedor configurado. O agente descreveu sua escolha como “terceiro” e clicou no quarto resultado, da Amazon. A tarefa terminou suspensa. Essa tentativa reprovou o critério de posição.

O contrato de seleção de links passou a receber as referências atuais que o modelo considera elegíveis, o critério de ordenação e a posição. O Rust resolve a referência na ordem do documento, ou na ordem escolhida pelo modelo quando o pedido traz outro critério. Referências repetidas, ausentes e posições fora do conjunto são rejeitadas antes do clique. A avaliação da chegada também recebe os rótulos públicos vizinhos da seleção anterior. A definição de quais itens atendem ao pedido continua com o modelo.

Na build com seleção pelo conjunto, o ensaio partiu de `oyvyo://newtab/`. A listagem observada no instante do clique foi Wikipédia, Spotify e “Home - Opeth - Official Website”. O clique atingiu a terceira linha e a mesma aba carregou https://www.opeth.com/. O avaliador retornou respostas abaixo do limite de confiança, registradas como `completion_confidence_insufficient`. O chat terminou em `suspended`. O clique passou e a entrega do resumo reprovou nessa execução. Os dois diálogos da tabela passaram novamente nos seus quatro turnos nessa build.

Uma segunda tentativa na mesma build partiu de example.org. O Google exigiu verificação humana. Após `navigation-wait-timeout`, o chat mostrou `operation_failed`; a aba foi mantida aberta para intervenção. O teste pendente requer conferir a resposta e o estado terminal no chat.

O SHA-256 de `app.asar` desta build é `de7fd95a483c59055ae09a7f49175558feb502395028d025fe6a191545506f8e`. Passaram 758 testes Rust, com 14 ignorados, e 5.054 de 5.055 testes Vitest. A única falha foi a divergência entre os hashes de `baseline-audit.json` e `acceptance-matrix.json`, também presente no HEAD anterior. O OpenSpec validou a change em modo estrito.

### Retomada após a verificação humana em 26 de novembro

Na aba original, o Google exibiu os resultados depois da intervenção. O checkpoint da execução iniciada antes da verificação (`task-1795733954098-1nbyzr`) estava em `cancelled`. O pedido de continuar pelo chat retornou erro de referência ao histórico. Reapresentar o objetivo na mesma conversa iniciou a execução `task-1795734459417-wp4hla` com `gpt-5-mini`, usando os resultados já abertos.

No instante do clique, os três primeiros resultados orgânicos eram Wikipédia, site oficial da banda e “Ouça músicas de Opeth”. O evento de clique atingiu o terceiro. A mesma aba carregou “Listen to Opeth Songs | Spotify” em https://open.spotify.com/artist/0ybFZ2Ab08V8hueghSXm6E. O conteúdo renderizado listava “Windowpane”, “Burden” e “Ghost of Perdition” entre as faixas populares.

O avaliador retornou `completion_confidence_insufficient`. O chat mostrou `Task suspended`. Pedidos posteriores de leitura na mesma conversa também terminaram em suspensão. O clique e o destino foram verificados. A retomada da execução original e a entrega do resumo com estado concluído reprovaram. [Captura do estado final do painel](./retomada-opeth-spotify-20261126.png).

### Retomada com o mesmo identificador e entrega no Spotify

Em 26 de novembro, a build macOS arm64 com `app.asar` SHA-256 `5de0fe82e777dcf3674fbc8630e29809037925905fcb4155edc7526362dc7a22` iniciou a tarefa `task-1795736036805-8nj88s` na aba `tab-1795736012996-t2n6g9857`, com OpenAI `gpt-5-mini`. O Google respondeu com HTTP 429. O quadro da verificação demorou a carregar. A página foi recarregada uma vez nessa aba e o usuário concluiu a verificação. A tarefa original voltou a observar os oito resultados.

Três mudanças observadas durante a avaliação suspenderam o planejamento. O pedido de continuar pelo chat encontrou um registro que o Rust havia reservado para recuperação operacional. Para testar a entrega preservando a instância do navegador, somente o processo do serviço Rust dessa instância de QA foi reiniciado. O catálogo aceitou a revisão 37 da tarefa original na mesma aba. Essa execução comprova recuperação assistida. A retomada inteiramente automática requer uma execução separada.

O observador do clique registrou, em ordem, “Opeth – Wikipédia, a enciclopédia livre”, “Home - Opeth - Official Website” e “Ouça músicas de Opeth”. O clique atingiu o terceiro item, e a aba abriu [Listen to Opeth Songs | Spotify](https://open.spotify.com/artist/0ybFZ2Ab08V8hueghSXm6E). O resumo exibido em português identificou o título e a URL e informou 983.919 ouvintes mensais, “Windowpane” e “Burden”, presentes no texto da fonte naquele momento. A resposta renderizada correspondeu à mensagem final do chat e o estado era `completed`. [Captura do painel com a conclusão](./opeth-retomada-mesma-tarefa-20261126.png).

Na rodada seguinte, o Google voltou a exigir intervenção. O chat mostrou “Waiting for access to the page” enquanto a tarefa `task-1795737039824-x8i928` permanecia na aba `tab-1795737031305-5cz91qory`. Ao liberar a lista, a primeira leitura chegou tarde para registrar a navegação e o checkpoint ficou em `dispatch_reserved`. A recuperação operacional do mesmo identificador permitiu clicar no terceiro resultado orgânico, agora o Instagram oficial. O resumo em português informou 472 mil seguidores, 182 contas seguidas e a limitação de acesso sem login. A resposta incluiu o título e https://www.instagram.com/officialopeth/. O estado exibido no chat e a disposição persistida passaram a `completed`. [Captura da tarefa concluída no Instagram](./opeth-instagram-retomada-20261126.png).

A correção subsequente registra a operação física já enviada como `dispatched`, com destino ainda desconhecido quando o documento está indisponível. A leitura seguinte verifica o efeito no documento atual. O teste de regressão do arquivo público verifica que esse recibo existe antes de liberar a página, que há um único despacho e que o mesmo identificador chega à conclusão.

### Retomada automática e cobertura dos links em páginas densas

Na build com o registro antecipado do despacho, a tarefa `task-1795737396245-nwum79` atravessou a verificação humana, recebeu a lista na mesma aba e retomou o planejamento automaticamente. O observador registrou nove resultados. A ordem inicial era Wikipédia, site oficial e Spotify. O primeiro clique atingiu o filtro Shopping. O agente continuou avaliando o objetivo, passou por filtros de produtos e terminou com `Task suspended`. Essa execução aprovou a retomada e reprovou a seleção e a entrega.

O documento de resultados dessa execução foi renderizado novamente em Chromium, com scripts e rede da página desabilitados. Das 120 referências projetadas pela versão anterior, 15 eram links e nenhuma correspondia a um título do documento. A correção reserva parte do limite para os links associados a títulos quando o conjunto precisa ser truncado. Na mesma reprodução, as 120 referências passaram a incluir 28 links, entre eles os três primeiros títulos na ordem observada. O modelo continua escolhendo os candidatos conforme o pedido.

A regressão em Chromium usa um documento de capítulos com 144 botões na área visível e 130 links de índice antes de três títulos. O navegador manteve controles visíveis, projetou os três títulos em ordem e conferiu por hit-test a identidade do link escolhido após a rolagem.

A build macOS arm64 com `app.asar` SHA-256 `ab5a7d254877333206619942fe39ca9d5e4bcff86fb11d918441f4adbc18b872` iniciou o ensaio público `task-1795737981221-fvoqu1` com OpenAI `gpt-5-mini`. O Google apresentou a verificação humana e o checkpoint registrou a operação enviada na aba `tab-1795737973294-lkknri7tj`. Nesse ponto, a seleção da fonte e a conclusão no chat ainda estavam pendentes.

### Resultados liberados em 27 de novembro

Após a verificação humana, a tarefa `task-1795737981221-fvoqu1` voltou a observar a mesma aba. Havia nove resultados orgânicos, e o terceiro era “Ouça músicas de Opeth”, do Spotify. Um aviso de opinião de 363 × 104 pixels ocupava o rodapé e declarava `aria-modal="true"`. Uma reprodução com a projeção dessa build na própria página encontrou 51 alvos e zero referências de links do documento. O agente foi parar na página inicial do buscador e suspendeu a tarefa.

A correção usa o teste de acerto do Chromium para verificar se há um controle interativo acessível fora do diálogo. Um modal nativo ou um fundo realmente bloqueado continua confinando as ações. No mesmo documento ao vivo, com o aviso aberto, a nova projeção apresentou 57 links e incluiu os três primeiros títulos na ordem observada. Os ensaios em Chromium passaram com aviso flutuante, camada cobrindo a página e diálogo modal nativo.

Para recuperar o ensaio original na mesma aba, a instrumentação acionou Voltar pelo histórico e enviou “Continue a mesma tarefa.” pelo chat do produto. O identificador permaneceu o mesmo. A build corrigida com SHA-256 de `app.asar` `e967bd0985db4ce80eb89e401234bf1130fc2f52f5055ba1f23f4cd85035cf34` também iniciou um ensaio separado com `gpt-5-mini` no perfil de teste já existente.

A retomada assistida na build anterior clicou em “Modo IA”. Essa contraprova foi interrompida depois do ensaio na build corrigida.

**Resultado da build corrigida.** A tarefa `task-1795776436026-r2f6ei`, na aba `tab-1795776419869-csvevo10s`, atravessou a verificação humana e retomou sozinha com `gpt-5-mini`. Nenhum comando de continuação foi enviado nessa rodada. No instante do clique nativo, os primeiros resultados orgânicos eram Wikipédia, Instagram e “Ouça músicas de Opeth”. O clique atingiu o terceiro. A mesma aba carregou [Listen to Opeth Songs | Spotify](https://open.spotify.com/artist/0ybFZ2Ab08V8hueghSXm6E).

O chat apresentou o título, a URL e o resumo em português. Os 983.919 ouvintes mensais, os nomes e as contagens de quatro faixas, além dos álbuns *Damnation*, *Ghost Reveries*, *Watershed* e *Blackwater Park*, foram conferidos no texto da página carregada. O painel registrou `Task completed` mesmo com a janela em segundo plano. Ao trazê-la para a frente, a mensagem renderizada correspondia à resposta registrada. O checkpoint do identificador original estava em `completed`. [Captura do chat concluído](./opeth-retomada-automatica-20261127.png).
