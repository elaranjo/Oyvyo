# Revalidação de alvos antes da entrada

Incremento de 3.4, ainda parcial. As guardas de destino de 2.6 continuam aplicáveis.

## Implementação

`targetIsActionable` é serializada no contexto inspecionado e usada por `VisualPerceptionLayer.isElementCurrent`. Além de identidade conectada, texto/valor e geometria observados, confere estado disabled (incluindo fieldset), aria-disabled, inert, visibilidade/opacidade da cadeia ancestral, ponto dentro do viewport e hit testing no centro exato autorizado. Não aceita pai/irmão que cubra o alvo. Percorre Shadow DOM e frames acessíveis, validando cobertura em cada nível e a projeção do ponto até a janela principal. Frames transformados, referências ausentes e erros de consulta não são tratados como seguros. A coleta considera as bordas do iframe ao compor coordenadas.

A operação é explícita: click permite readonly para calendários; text exige input/textarea editável ou contenteditable real, sem inferir editabilidade apenas de role ou classe; select exige SELECT. O executor passa a operação correta. ActionAgent relê o alvo depois do movimento do ponteiro antes do clique, antes de focar um campo e novamente depois da espera antes de digitar. Para texto com ID, o foco deve continuar no nó observado. A ativação alternativa por XPath foi retirada desse caminho: um nó substituto visualmente igual não vira receptor silencioso.

`HumanInteraction.replaceText` pede metadados CDP com returnByValue, percorre foco em Shadow DOM/iframe acessível e recusa ausência/erro de metadados, readonly/disabled e seleção insuficiente de conteúdo existente. Não usa seleção de outro nó, pai com role textbox, delete por comprimento ou Select All global como fallback. Editores reais preservam seleção por Range no documento proprietário. ActionAgent propaga falha operacional em vez de anunciar substituição aplicada. Os dois logs de entrada do ActionAgent deixaram de imprimir o texto digitado; isso não atesta minimização de todos os logs do produto.

## Evidência

Testes unitários exercitam cobertura, remoção, geometria, valor, inert, aria-disabled, visibilidade, opacidade, viewport, readonly, role não editável, alvo que muda após movimento e perda de foco. O teste nativo Chromium cria um overlay irmão sobre um botão, torna um campo readonly depois da coleta e substitui um botão por clone idêntico. A entrada de texto real e os fluxos de autocomplete/calendário continuam cobertos pelo smoke, com planner/avaliador de fixture e Qwen/ShowUI reais nos seus papéis declarados.

Uma execução intermediária nativa falhou ao recusar metadados ausentes: revelou que Runtime.evaluate não tinha returnByValue. Essa falha não foi aprovada; a consulta foi corrigida e o smoke repetido com o código atualizado.

## Ainda pendente em 3.4

A checagem não é atomicidade com Input.dispatch* e não torna o main world confiável. Referências backend/CDP/isolated world, identidade por geração através de todo o contrato, invalidação por documento/frame e todos os caminhos de coordenadas/AX ainda precisam de conclusão e prova. Os caminhos manuais antigos sem ID continuam tendo fallbacks; sua existência não comprova compatibilidade com uma ação agêntica autorizada. Cobertura nativa de frames/Shadow DOM e actionability em todas as plataformas também continua pendente. Não marcar 3.4 completa com base apenas neste incremento.

## Identidade de coleta — incremento subsequente

Cada coleta agora recebe observationId aleatório do host. O mesmo identificador acompanha marcas sanitizadas, o registro de nós no documento e `targetObservation` no comando montado pelo runtime; não é uma concessão de permissão nem um segredo. O modelo não escolhe esse identificador no caminho ativo. O executor e as checagens tardias do ActionAgent preservam a identidade autorizada, inclusive durante espera na fila. Um ID numérico reaproveitado em outra coleta não resolve a decisão anterior. Teclas com observação vinculada também exigem foco da mesma coleta.

O runtime compara a identidade do cache antes de aceitar consentimento, inclusive em alvos sem contexto de formulário. Consultas de destino/actionability conferem identidade antes e depois da espera da resposta. Início de coleta, falha e unmark invalidam referências anteriores. Um epoch do host impede instalar o retorno de uma coleta atrasada sobre a nova; a checagem no documento recusa registro de outra coleta.

Testes cobrem coleta nova com mesmos IDs/geometria, aprovação durante recolleta, consulta em voo invalidada, comando antigo na fila, tecla de observação antiga, coleta falha e resposta atrasada. O smoke nativo exige que um clone seja recolhido com o mesmo ID numérico, confirme a geração atual e rejeite tanto actionability quanto leitura de contexto usando a geração anterior.

Esse incremento resolve a reutilização de IDs entre coletas no caminho descrito; não constitui isolamento do main world. A identidade de documento/frame/backend, todos os adaptadores AX/coordenadas, os limites entre escopo de aba e conexão CDP e a corrida entre última checagem e evento de entrada ainda exigem conclusão em 3.4. O UUID de coleta não substitui perfil/aba/revisão/geração Rust nem autoriza sozinho uma ação.

## Registro em contexto isolado — incremento subsequente

`AgentWorld` cria um mundo CDP com nome aleatório por instância e `grantUniveralAccess: false`. Toda coleta, registro, contexto de interação, actionability e apresentação de marcas do `VisualPerceptionLayer` passa por `BrowserManager.evaluateAgent`. Não há fallback ao main world se criação, escopo ou transporte forem incompatíveis. Os aliases evaluate/evaluateAgent dos fixtures unitários são explícitos e sintéticos, não um comportamento de produção.

Cada operação usa o frame principal atual e seu loaderId, contexto explícito em Runtime.evaluate e conferência posterior do mesmo documento. Eventos de navegação, remoção de frame, limpeza de contextos e disconnect incrementam um epoch; respostas atravessando esses eventos são descartadas sem repetir a expressão. Falha ao instalar o transporte de eventos não deixa um tracker parcial utilizável na chamada seguinte. BrowserManager também vincula cliente, perfil, aba, target e revisão de attach/disconnect, rejeitando inclusive detach/reattach ao mesmo escopo durante a espera.

O registro `window.__oyvyoTargets` existe apenas no mundo do agente. A página compartilha o DOM, mas seus globais, Map e wrappers/protótipos JavaScript não são as referências usadas pela checagem. Não se concede acesso a frames entre origens. Alterações reais do DOM continuam dados não confiáveis e podem invalidar o alvo.

`smoke_agent_world.cjs` executa BrowserManager e o adaptador WebContentsDebugger reais, em perfil temporário e servidor loopback sintético. Confere invisibilidade do registro no main world, registro falso apontando ao decoy, monkeypatch de Map/getBoundingClientRect, consulta pendente reconhecida por evento CDP seguida de navegação, rejeição do resultado antigo e nova coleta válida. O teste não carrega modelos nem acessa provider/clipboard. O smoke agêntico completo preserva Qwen/ShowUI reais e fixtures de planner/avaliador declaradas.

A fronteira agora isola o registro e as consultas da percepção. Isso não atesta que todos os demais leitores/escritores do produto estejam isolados: `TASK_OBSERVATION`, partes de HumanInteraction, AX e caminhos manuais/coordenadas continuam exigindo integração/revisão nas tarefas 2.6/3.1/3.4. Tampouco elimina a corrida final entre checagem e Input.dispatch*. Os gates nativos de todas as plataformas e a aceitação com providers reais permanecem pendentes. Não marcar a tarefa completa apenas pela disponibilidade do mundo isolado.

## Preparação de entrada em contexto isolado — incremento subsequente

`HumanInteraction` recebe o evaluator isolado de BrowserManager na inicialização real do app. Seleção de texto, select e scroll usam somente essa fronteira. Ausência, exceção ou resultado inválido não provocam Runtime.evaluate no main world. O receptor focado é percorrido em Shadow DOM e frames acessíveis até um limite fixo; falha/inacessibilidade não escolhe outro campo.

Preparação de texto recusa readonly/disabled (incluindo fieldset) e metadados malformados; retorna apenas tamanho e seleção, sem exportar o valor. Se o cliente CDP muda durante a seleção, não envia Backspace nem texto ao substituto. As operações da inserção usam o cliente capturado para evitar reconsulta de um getter entre eventos. A seleção para contenteditable usa Range no documento proprietário. CDP fornece os eventos nativos de input: foi removido o envio posterior de change/input sintéticos ao elemento que por acaso estivesse focado após a espera.

Select exige controle focado conectado/habilitado, opção existente habilitada e optgroup habilitado. Usa o índice da opção elegível, evitando que valores duplicados selecionem a primeira opção desabilitada. Retorna somente booleano literal; dispatch DOM de input/change representa a operação de select, não confirmação de entrega. Scroll exige deslocamento finito e confirmação da execução da expressão isolada, sem fingir sucesso quando a consulta falha.

O smoke BrowserManager/CDP real executa substituição apesar de getters e método select adulterados no main world, verifica input nativo trusted, bloqueio readonly, seleção de opção habilitada/duplicada e substituição em contenteditable e Shadow DOM. O smoke agêntico completo mantém autocomplete/calendário e Qwen/ShowUI reais. Fixtures unitários/simulados fornecem um evaluator declarado; não são prova de isolamento de produção.

Ainda faltam outros leitores de ActionAgent/executor, referências/backend de todos os adaptadores e o intervalo final entre checagem/seleção e Input.dispatch*. Capturar o objeto cliente não impede sozinho retarget de um adaptador persistente; as guardas de escopo existentes reduzem decisões antigas, mas isso não é transação atômica. Metadados operacionais positivos não substituem verificação independente de efeito/entrega. A tarefa 3.4 permanece aberta.

## Checagens de foco e estado do ActionAgent — incremento subsequente

As consultas JavaScript de ActionAgent passam por evaluateAgent: dimensões para coordenadas, foco editável e tamanho do conteúdo atual. Viewport ausente/inválido com BrowserManager disponível interrompe antes de mover o ponteiro; falha de leitura de tamanho não vira campo vazio. Não há fallback dessas consultas para evaluate no main world.

A checagem de foco percorre o receptor atual de Shadow DOM/frames acessíveis, exige editabilidade real, visibilidade e estado habilitado/gravável. Role textbox sozinho não torna um container editável. Foi removida a busca de campo filho/irmão/ancestral para compensar um clique que não focou um receptor editável, assim como a execução de clickTarget não solicitado retornado com um resultado de foco. Coordenadas de texto agora dependem do foco realmente produzido pelo clique; não há chamada de focus em outro controle para fingir sucesso.

O teste BrowserManager/CDP real, com getters do main world adulterados, passa pelo ActionAgent para substituir texto existente antes de Enter e confirma o valor real. Um container com role textbox, tabindex e input descendente é recusado sem focar ou modificar o descendente. Os fixtures de contrato declaram explicitamente foco/dimensões isolados; resultados sintéticos não comprovam actionability nativa. A suíte também cobre evaluator ausente/indisponível sem uso de main world e estado de texto desconhecido sem digitar/submeter.

Ainda pendente: caminhos AX e coordenadas mantêm resolução/snap legados em outros trechos; este incremento não declara todos eles compatíveis com o alvo autorizado. Leitores operacionais do executor, escopo/identidade em todos os adaptadores e a corrida final entre checagem e evento continuam em 2.6/3.4. O fato de o viewport vir de contexto isolado não prova por si só identidade ou unicidade de um alvo visual.

## Coordenadas e AX sem substituição de alvo — incremento subsequente

Comandos de coordenadas usam pixels CSS do viewport, que também é a saída normalizada do grounding atual. Não há snap magnético para vizinhos nem inferência de device pixels a partir de um ponto fora do viewport. Pontos não finitos, negativos ou fora do viewport verificado são recusados. Não foi removido o grounding visual: seu ponto CSS chega ao CDP sem deslocamento para outro controle.

Comando AX resolve um único nó acionável do CDP com backend DOM ID e geometria. Identificador, role e nome fornecidos precisam corresponder; nome é exato, sem substring. Ausência, ambiguidade, troca de escopo ou falha do despacho propagam erro sem clicar nas coordenadas alternativas. Foco via AX também precisa produzir um receptor editável real. Click com ID pelo comando genérico recebeu a mesma revalidação tardia de actionability do caminho clickId.

AccessibilityTreeExtractor deixou de substituir Accessibility.getFullAXTree por uma coleta JS no main world. Campos e referências backend da árvore nativa são preservados. O helper de busca textual aproximada continua disponível para consulta/ranking, mas não escolhe o alvo dessa execução.

O teste nativo registra a coordenada clientX recebida pelo clique e confirma que não foi deslocada para o centro próximo. Exercita botão AX único com coordenadas conflitantes, usando o botão exato, e nomes duplicados sem nenhum clique de fallback. As regressões de grounding ShowUI real continuam no smoke completo. Testes de contrato recusam evidência AX forjada via Runtime, pontos inválidos e falha na fase mousePressed sem trocar o alvo.

## Uma tentativa de mutação por autorização

A suíte de falha encontrou repetição oculta na ActionQueue (o padrão anterior era duas tentativas). Agora a fila permite uma tentativa para mutações, inclusive quando alguém pede maxAttempts maior; ActionAgent também solicita uma tentativa explicitamente. Só o probe read-only checkCDP pode pedir repetição local, limitada a três tentativas com orçamento inteiro válido. Nova tentativa de mutação pertence ao runtime, após observação/reconciliação e autorização pertinentes; a fila não presume que uma exceção significa ausência de efeito.

Um teste registra efeito antes de falhar e comprova uma única chamada; outro falha na fase mousePressed e comprova um único press, sem fallback físico. Isso corrige a fila interna, além da proteção já existente no executor externo. Não atesta a política central completa de recuperação (6.x), crash/journal (7.x), atomicidade entre validação e despacho ou actionability completa de referências AX/coordenadas (3.4), que permanecem pendentes.

## Identidade de documento e nó AX na fronteira do press — incremento subsequente

Antes de coletar o alvo AX, BrowserManager cria uma referência congelada de documento (frame/loader/epoch) registrada apenas no host por WeakMap. Um objeto com os mesmos campos não é aceito como referência válida. A referência mantém cliente e revisão de perfil/aba/target/attach; navegação, detach/reattach e limpeza de contexto invalidam sua utilização.

CdpInputDispatcher ganhou a etapa beforePress depois de mouseMoved. ActionAgent usa essa etapa obrigatoriamente nos seus caminhos AX. A guarda confere documento/epoch, consulta getPartialAXTree do backend original, rejeita mudança de role/nome/valor/disabled, resolve o backend no contexto isolado e faz hit testing/estado/geometria do nó real por callFunctionOn. Texto usa operação text e recusa readonly antes de focar por clique. Resultado que atravessa alteração de documento/escopo não autoriza press. A limpeza dos objetos remotos também é seguida de conferência do epoch, para não aceitar uma invalidação ocorrida durante a liberação.

Referências DOM remotas pertencem a objectGroup aleatório transitório, liberado em finally inclusive em falha. Só um booleano sai da checagem; texto/valor DOM usados internamente no mundo isolado não são devolvidos por ela. A guarda não repete consultas/ações em outro documento e mantém a regra de uma tentativa da fila.

A geometria AX agora prefere a quad de borda de DOM.getBoxModel, compatível com getBoundingClientRect; comparar a quad de conteúdo causava recusa de botões com padding/borda. A primeira execução nativa revelou essa diferença e não foi aprovada. Valores de inputs preservam whitespace exato para comparar a evidência backend, sem converter alteração de valor em equivalência pela aplicação de trim.

O smoke nativo mantém o clique AX válido e adiciona cobertura e clone substituto criados por mouseover: ambos são recusados antes de mousePressed, sem clique alternativo. O caminho de texto AX recusa readonly. Contratos unitários cobrem referência forjada, semântica alterada, exceção, navegação, reset durante liberação, contexto explícito na resolução e liberação de objectGroup; o teste de ordenação comprova que o único evento quando a guarda rejeita é mouseMoved.

Isto fecha a checagem backend do caminho AX descrito, não toda a tarefa 3.4. Ainda faltam vínculo de layout/frame para pontos visuais, escopo em todos os dispatchers/seleção e corrida após a última guarda. Frames entre origens/OOPIF e transformações sem prova continuam indisponíveis, sem fallback para outro alvo. As exigências de recuperação/crash, minimização de outros leitores e aceite nativo completo permanecem abertas.
