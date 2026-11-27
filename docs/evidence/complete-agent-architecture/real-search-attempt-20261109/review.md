# Ensaio real de pesquisa e resumo (0.7)

Data: 2026-11-09

## Configuração observada

- App iniciado do checkout de desenvolvimento com `npm start`, no macOS arm64.
- Perfil `Default`; provedor OpenAI selecionado; chave continuou mascarada na interface.
- Catálogo mostrou 96 modelos; `gpt-5-mini` estava selecionado para Controller, Action e Planning; `gpt-5-nano` para Perception.
- A configuração de envio remoto de screenshots aparecia habilitada. Este ensaio não observou nem registrou transferência de screenshot; a solicitação era uma leitura de fonte pública.
- O usuário confirmou que o Mac estava desbloqueado antes da continuação.

## Solicitação e resultado

Solicitação: pesquisar no Google o resultado da missão DART da NASA, abrir uma fonte oficial, ler a página e resumi-la em português citando título e URL; não aceitar snippet como leitura.

A mensagem apareceu no painel do agente. O painel permaneceu em `Generating action plan...` por mais de dois minutos, sem abrir o Google, sem abrir uma fonte e sem entregar resposta ou erro visível. A barra de endereço permaneceu em `oyvyo://newtab/`. O painel exibia duas abas chamadas `Nova Aba`, com a segunda selecionada; como nenhuma página foi aberta e não foi possível confirmar a aba vinculada ao task, isto não comprova continuidade em segundo plano nem independência de aba.

Depois da inspeção da telemetria sanitizada da mesma sessão, a causa imediata ficou mais específica: o planejador propôs `click` sem `target_id`; a política Rust classificou como `mutating` e `ask`. A autorização ficou pendente por 60 segundos e foi registrada como `human_consent`/`deny`, seguida por `agent-task-failed` na fase `planning` com `permission_denied` e `chat-aborted`. Não havia cartão de autorização visível no painel capturado. Portanto, a chamada de planejamento produziu uma ação; o bloqueio ocorreu na falta de alvo verificável e na autorização humana que não chegou a ser exibida/resolvida. A interface conservou o estado visual `Generating action plan...` depois da falha, o que explica a impressão de chamada ainda em andamento.

## Controles e limites da evidência

- Controles sintéticos já previstos no fluxo: `npx vitest run src/tests/browser_task_runtime.test.ts -t 'searches, opens a pertinent source|reports a source access limit'` — **2 passaram**, 474 não selecionados.
- A detecção de modelos confirmou que o app tem configuração OpenAI carregada. A telemetria da tarefa também mostra `provider: openai` e `action_policy_evaluated`, portanto o provider respondeu com uma proposta; o gargalo desta rodada foi a ação não vinculada e a etapa de consentimento.
- A política já permite pesquisar a partir de `/newtab/` quando o alvo observado é o campo ou o botão submit seguro da busca. A proposta real veio sem `target_id`, então não correspondia à exceção estreita e foi encaminhada para consentimento. A ausência do cartão na interface, apesar de o runtime aguardar por 60 segundos, é um defeito de apresentação/roteamento que também precisa ser resolvido.
- Não houve evidência de busca Google, resultado pertinente, fonte aberta/lida, resumo fundamentado ou referência. Este ensaio **falhou antes da pesquisa** e não satisfaz 0.7.

## Próxima investigação

Inspecionar por que o evento de autorização não ficou visível no painel e corrigir sua entrega/estado terminal. Para `/newtab/`, manter a regra vinculada a um alvo verificável: orientar o plano a referenciar o controle observado e não encaminhar um clique sem alvo para uma espera silenciosa de 60 segundos. Não autorizar clique genérico por coordenadas ou apenas pelo texto do objetivo. Depois, repetir Google → fonte → resumo e verificar o vínculo da tarefa ao tab original durante uma troca de aba.

## Correção preparada nesta continuação

O prompt de planejamento agora acrescenta uma orientação condicional quando a origem é a Nova Aba e o objetivo pede navegação/busca: usar o campo editável e submitter observados, cada um pelo `target_id`, sem clique genérico/sem alvo ou coordenadas. A própria mensagem delimita que a autorização do host continua restrita ao formulário GET observado na mesma origem. Não há exceção nova que autorize cliques genéricos.

Verificação: teste do planejador `planner_explicitly_grounds_requested_search_from_the_new_tab_page` passou (1/1); controles Rust `requested_newtab_search` passaram (6/6); build de release do sidecar passou; `git diff --check` e `openspec validate complete-agent-architecture --strict` passaram. O Electron foi reiniciado para carregar o sidecar corrigido, mas a tela bloqueou novamente durante o reinício. Ainda não foi possível confirmar a configuração OpenAI na interface nem repetir a solicitação real; não houve nova evidência de execução e 0.7 permanece aberta.

## Correção do runtime e revalidação sintética

Na retomada, a regressão revelou que a rejeição geral de cliques sem alvo executava antes do tratamento específico de busca na nova aba. Assim, a instrução para replanejar por `target_id` não chegava à política de consentimento e a proposta era descartada sem o motivo explícito. O tratamento foi movido para antes dessa rejeição: somente para pedido explícito de busca no Google em `oyvyo://newtab/`, com exatamente um submitter GET da mesma origem observado e proposta sem alvo/coordenadas, o runtime descarta a proposta e solicita um novo plano com os IDs observados. A execução não ganha autorização nova; a política do host continua exigindo o controle observado.

Verificações desta retomada: regressão focal de descarte/replanejamento **1/1**; arquivo completo `src/tests/browser_task_runtime.test.ts` **477/477**; `npx tsc -p tsconfig.build.json --noEmit`, `git diff --check` e `openspec validate complete-agent-architecture --strict` passaram. Os testes são sintéticos; não equivalem a inferência real nem comprovam que o provider seguirá os IDs sugeridos.

O usuário informou que o Mac estava desbloqueado, porém o CUA retornou novamente que a sessão estava bloqueada e não listou o Oyvyo. Não foi possível executar um novo ensaio pelo app ou validar a apresentação de autorização nesta build. Nenhuma pesquisa/fonte/resumo real foi observado; 0.7 permanece aberta, aguardando a sessão ficar acessível e a repetição do fluxo Google → resultado → fonte → resumo, incluindo troca de aba/janela.

## Tentativa de retomada em 2026-11-17

Após o usuário confirmar que o Mac estava desbloqueado, o CUA ainda retornou `The Mac is locked and automatic unlock is paused because physical input was detected` e não enumerou apps nativos. O bundle arm64 existente (`release/mac-arm64/Oyvyo.app`) foi iniciado pelo sistema e o processo `Oyvyo` permaneceu ativo, mas isso não tornou a janela acessível pelo CUA. Não houve interação com abas do Chrome nem nova chamada ao provider. O teste Google → resultado pertinente → fonte → resumo e a troca de aba/janela não foram executados; a tarefa 0.7 continua aberta.

## Build atual para retomada em 2026-11-17

O bundle aberto antes desta etapa tinha `app.asar` de 2026-11-09, anterior às alterações atuais do runtime. Instalei as dependências declaradas com `npm ci` e gerei novamente `release/mac-arm64/Oyvyo.app` usando Node 24.22.1, conforme `.nvmrc`. `npm run package:dir:mac` concluiu: compilou sidecar/UI/TypeScript/preload, empacotou Electron arm64 e verificou os recursos; o verificador confirmou que os runtimes de modelos embarcados estão ausentes. O empacotador não assinou o app porque os certificados disponíveis estão expirados. O processo da build nova está ativo, porém `cua.getApp(...)` voltou a responder que o Mac está bloqueado e não permitiu ler a janela. Não houve entrada no app, chamada à OpenAI, navegação ou alteração de abas. Portanto este pacote atualiza a condição de preparação, não a aceitação funcional: 0.7 segue aberta.

Na retomada sequencial em 2026-11-09, o CUA foi consultado novamente e ainda retornou Mac bloqueado, sem apps nativos listados. A build atual foi preparada com `npm run build` após as correções de runtime; compilação release do sidecar, UI, TypeScript, preload e ícones terminaram com código zero (o Rust emitiu 38 avisos `dead_code`). O build não é prova do fluxo: a tarefa real não foi executada, a autorização visual não foi revalidada e a pesquisa/resumo continua pendente.

## Ensaio real em 2026-11-21

Configuração: app macOS arm64 recompilado; interface OpenAI detectou 99 modelos; `gpt-5-mini` estava selecionado para Controller, Action e Planning, e `gpt-5-nano` para Perception. Nenhuma credencial foi alterada e nenhum screenshot foi enviado.

Solicitação: pesquisar no Google os objetivos da missão Artemis II, abrir a fonte oficial da NASA mais pertinente, ler a página e resumir com título e URL. Durante o planejamento, a aba da tarefa foi mantida em segundo plano enquanto uma nova aba era selecionada. A observação do runtime registrou a consulta preenchida na aba original sem roubar a seleção da nova aba.

Resultado observado: o log sanitizado registra uma ação `type` autorizada, executada e verificada; uma nova observação; avaliação de efeito `confirmed`; e avaliação de conclusão `pending`. Depois, o agente falhou na fase `planning`, geração 2, com `reasonCode=operation_failed` e `errorName=Error`. Não há evento de clique/submissão. A interface informou que a busca não foi enviada e que a tarefa falhou. Não houve resultados Google, fonte aberta/lida ou resumo. A rodada comprova somente a digitação verificada e a preservação da aba em segundo plano durante esse trecho; não satisfaz 0.7.

A telemetria sanitizada não contém causa suficiente para atribuir a falha a provider, protocolo ou runtime; a detecção do modelo e a execução anterior não identificam a causa da falha posterior. Nesta continuação, o CUA deixou de enumerar aplicativos nativos e retornou uma mensagem de bloqueio do próprio acesso CUA. Isso é uma falha do conector observada, não prova independente de que o macOS esteja bloqueado.

Instrumentação adicionada nesta continuação: registrar a subetapa de planejamento e, antes do cancelamento/encerramento, os contadores e o último tipo de falha disponíveis no contexto Rust. Os dados continuam passando pela allowlist sanitizada; prompts, respostas do modelo e texto da exceção não são persistidos. Vitest focal: 493/493; TypeScript de produção, ESLint focal e `git diff --check` passaram. A instrumentação ainda não foi exercitada numa nova execução nativa. Repetir Google → resultado pertinente → fonte → resumo e incluir a troca de aba após localizar o erro.

Complemento da instrumentação: uma regressão de integração do runtime agora simula falha na chamada de próxima decisão e verifica que o diagnóstico preserva `stage=planning_request`, os contadores de falha do provider e a ausência do texto privado da exceção. Resultado: 1/1; TypeScript de produção, ESLint focal e `git diff --check` passaram. Essa fixture verifica somente a trilha de diagnóstico, não a causa da falha real nem a entrega do fluxo 0.7.

## Releitura do registro local em 2026-11-21

O arquivo sanitizado `~/Library/Application Support/oyvyo/logs/session-2026-11-21T12-56-42-160Z.json` permite reconstruir a tentativa sem inferir uma causa que ele não contém. Às 12:58:52Z, o Rust registrou uma proposta e a seleção autorizada da ação `type`; às 12:58:53Z, `command-executed`, `command-verified` e `rust-task-step` confirmaram sua execução. A geração 2 foi observada às 12:58:54Z; às 12:59:02Z o efeito foi `confirmed`, e às 12:59:16Z a avaliação do objetivo ainda era `pending`. Às 13:00:24Z, `agent-task-failed` registrou `phase=planning`, `generation=2`, `reasonCode=operation_failed` e `errorName=Error`; não há evento de submissão. O evento posterior `rust-task-stopped` com estado `Cancelled` é o encerramento após a falha, não evidência de cancelamento pelo usuário.

Esse log foi produzido pelo pacote cujo `app.asar` local está datado de 2026-11-17. Ele não contém o campo `stage` nem o contexto de recuperação acrescentados depois no código-fonte, portanto não permite saber se a exceção veio da preparação, checagem da observação, requisição ou resposta do planejamento. Na última amostra de recuperação anterior, a chamada externa da geração 1 ainda tinha zero falhas; isso não determina o resultado da geração 2. O código da build atual classifica exceções sem tipo reconhecido como `operation_failed`; não há base suficiente para atribuir a causa a autenticação, autorização, troca de aba, provider ou runtime.

Às 13:32Z, a automação CUA conseguiu ler a janela do Oyvyo e a interface mostrou a busca ainda não enviada e a tarefa como falha. Uma tentativa posterior de interagir com a janela retornou `Computer Use server error -10005: noWindowsAvailable`; novo inventário ainda listou Oyvyo como processo em execução. Isso confirma uma falha intermitente do canal CUA para a janela, sem comprovar que o computador esteja bloqueado. A instrumentação atual ainda precisa ser executada em uma build nova, e a aceitação 0.7 segue aberta.

## Diagnóstico e correção seguinte em 2026-11-21

O log sanitizado `session-2026-11-21T14-29-24-211Z.json` fecha a causa funcional desta tentativa melhor do que o erro genérico anterior: o provider respondeu e não houve falha de autenticação/rede (`externalProviderFailures=0`). Depois de preencher e confirmar o campo, o planejador propôs repetição; também tentou assistência sem dependência humana demonstrada e recebeu `invalid_enqueue`. O fluxo encerrou após 6 chamadas externas, 3 rejeições de proposta e `invalid_output`, sem submeter a busca. O problema observável, portanto, é que a orientação em texto não restringia as propostas permitidas nesse próximo estado.

Correção no código-fonte: quando o pedido explícito de busca começa em `oyvyo://newtab/` e a observação confirma o campo ativo preenchido e exatamente um submitter de formulário GET same-origin, o schema tipado da próxima geração admite somente `click` no `target_id` desse submitter. As alternativas de conclusão e ajuda são removidas apenas para essa transição. A autorização normal de ação e a verificação do efeito de navegação continuam obrigatórias. Testes focados de schema, continuação por prompt e pedido de busca passaram; `openspec validate complete-agent-architecture --strict` e `git diff --check` passaram.

Estado do ensaio: a correção ainda não está na build aberta. O processo `Oyvyo` foi observado ativo, mas a enumeração CUA retornou erro de acesso e nenhum app nativo, enquanto as abas do Chrome continuaram enumeradas. Isso não permite concluir que o macOS esteja bloqueado e não substitui nova execução. Reempacotar, carregar a correção e observar Google → resultado pertinente → fonte → resumo, mantendo outra aba em primeiro plano, continua sendo o próximo gate de 0.7.

## Pacote isolado e estado atual da sessão

Para preservar o bundle em execução, a correção foi empacotada separadamente em `/tmp/oyvyo-0.7-candidate/mac-arm64/Oyvyo.app`. A verificação de recursos passou; o sidecar empacotado tem o mesmo SHA-256 do binário release compilado (`ffd2588baf1ac7f0cda703eb9bfab175edffcbbeab289fd8862acb54c627da2a`) e não inclui runtimes de modelos embarcados. A assinatura foi ignorada pois as identidades locais estão expiradas. O teste integrado do schema passou (1/1).

O estado da sessão mudou em relação às observações anteriores: agora `CGSessionScreenIsLocked=Yes` aparece no registro `IOConsoleUsers`, e `NSWorkspace.frontmostApplication` retorna `loginwindow`; usuário `ernanelaranjo`, sessão on-console e login concluído. Isso confirma bloqueio atual do macOS, além da mensagem do CUA. O processo Oyvyo segue ativo, mas não houve ensaio real pós-correção; aguardar desbloqueio manual é necessário para carregar/operar o pacote e completar Google → resultado pertinente → fonte → resumo com outra aba em primeiro plano. A tarefa 0.7 permanece aberta.

## Ensaios no Oyvyo empacotado em 26 de novembro

O pedido no painel foi pesquisar no Google os objetivos da missão Artemis II, abrir um resultado oficial da NASA, ler a página e entregar em português um resumo com título e URL. O ensaio começou no Google. Após o início, uma segunda aba ficou selecionada. O operador não escolheu o resultado nem escreveu o resumo. O painel usou a configuração existente da OpenAI, com `gpt-5-mini` em planejamento, ação e conversa e `gpt-5-nano` em percepção.

* `session-2026-11-26T12-34-31-364Z.json`. O navegador pesquisou e abriu a versão traduzida da página Artemis II. Na geração 4, a primeira rejeição do planejador foi `malformed_decision`. A seguinte foi `missing_effect_dependency`. A tarefa acabou suspensa. Este registro identifica a classe da primeira rejeição, mas não contém a resposta bruta para atribuir um campo específico.
* `session-2026-11-26T12-41-09-288Z.json`. A instrumentação do parser ativo registrou a primeira rejeição específica como `native_command_invalid`, seguida de `malformed_decision`. O controlador recusou a alegação de dependência humana. A interface mostrava o documento traduzido da NASA em um quadro e a segunda aba selecionada. Não houve resumo.
* Uma repetição às 12h49Z usou um processo iniciado às 12h41Z. Ela foi excluída da validação da correção seguinte. Para o ensaio válido foi conferido o horário de início do novo par aplicativo/sidecar.

O pacote mantém `TYPED_EFFECT_WIRE_READY=false`. A proposta de ação passa por `parse_action_response`. Restrições no planejador exclusivamente tipado não chegam a esse fluxo. A correção alinha o schema ativo ao contrato de justificativa e dependência, expõe destinos públicos inteiros junto aos links observados e identifica erros de forma sem persistir argumentos do modelo. Quando o documento principal é a interface de tradução, o planejador também pode usar o destino HTTPS original declarado pelo tradutor. O destino é uma opção de navegação e ainda passa pela política de ação. Uma citação continua exigindo evidência do conteúdo lido.

Na primeira build que expunha a origem do tradutor, a sessão `session-2026-11-26T12-51-44-984Z.json` registrou duas tarefas. Na primeira, a geração 3 chegou a zero rejeições e selecionou uma operação nativa sensível. O runtime suspendeu antes de executá-la. Na segunda, o termo de pesquisa estava em inglês e a resposta deveria ser em português. O painel pediu autorização para criar uma aba já no Google, antes de pesquisar. Essa autorização expirou. A ferramenta proposta fugia do escopo das duas entregas pedidas.

A build seguinte passou a usar as entregas já classificadas na etapa de intenção. Para pesquisar e abrir fontes, a tarefa nova começa com as ações de página na aba vinculada. Um objetivo que inclui uma operação de navegador adicional mantém a descoberta de ferramentas nativas. A limitação se aplica apenas à primeira revisão do objetivo. O teste sintético de busca cobre essa escolha com as capacidades nativas disponíveis e confere o conteúdo da fonte em separado do trecho dos resultados.

Na sessão `session-2026-11-26T13-00-52-309Z.json`, o agente digitou os termos em português, pediu aprovação para enviar o formulário do Google e abriu o resultado traduzido da NASA em segundo plano. A submissão recebeu aprovação pontual no painel. A avaliação pediu uma leitura estrutural adicional, permaneceu inconclusiva e o planejador recebeu `invalid_enqueue`. O registro dessa versão agrega vários motivos sob esse código. A inspeção do código e o controle reproduzível mostraram uma divergência: o endereço original explicitamente apresentado ao planejador não era reconhecido como destino observado em `recovery_diagnosis::basis` quando não aparecia também como link ou no pedido do usuário.

O sidecar agora vincula esse destino à impressão digital da observação corrente e à intenção de pesquisar e abrir fonte. A comparação exige a URL integral validada, mantém o bloqueio de observações protegidas e passa pela autorização normal de navegação. O controle rejeita outro caminho no mesmo domínio, pedido somente de leitura da aba e observação protegida. A ausência de base de recuperação passou a ter uma categoria própria no diagnóstico sanitizado.

Na sessão `session-2026-11-26T13-08-21-175Z.json`, a tarefa iniciada às 13h15Z chegou aos resultados e abriu a fonte traduzida com a Nova Aba selecionada. O envio da busca recebeu aprovação no painel. A primeira recusa após a leitura inconclusiva foi `alternative_basis_unavailable` às 13h18min28Z. O segundo reparo também falhou e a tarefa foi suspensa. O caso de teste do destino original passou, mas a recuperação da variante traduzida ainda não ficou comprovada no navegador. Os logs preservam apenas a classe da recusa e não permitem recuperar a URL candidata ou atribuir uma causa adicional específica.

### Aceite do percurso com fonte HTML em português

A mesma sessão do pacote final incluiu dois controles adicionais. Às 13h19Z, a busca em inglês abriu um PDF oficial da NASA com as prioridades e os objetivos de Artemis II. A leitura adicional do visualizador não produziu evidência suficiente para um resumo. O controlador suspendeu às 13h22min25Z. Não houve entrega nesse controle.

Na tarefa seguinte, o pedido foi pesquisar “coala Wikipédia”, abrir o verbete em português e responder sobre habitat e alimentação, com título e URL. A tarefa começou no Google. Uma Nova Aba ficou selecionada antes da primeira ação e permaneceu assim até depois da conclusão. O agente preencheu a consulta. O Decision Gate pediu aprovação para enviar o formulário de pesquisa ao Google e o operador aprovou essa ação uma vez. O agente abriu o resultado por conta própria. O log registrou o clique na fonte às 13h25min17Z, o efeito confirmado às 13h25min27Z e a avaliação do objetivo `complete`, com `completed=true`, às 13h25min39Z. A mensagem final foi registrada às 13h25min49Z.

Após o término, o operador voltou à aba da tarefa e conferiu no chat o título “Coala – Wikipédia, a enciclopédia livre” e a URL https://pt.wikipedia.org/wiki/Coala. O resumo localizou o animal no leste e sul da Austrália, mencionou Queensland, Nova Gales do Sul, Vitória e Austrália do Sul e explicou a alimentação à base de folhas de eucalipto. Os trechos correspondentes estavam presentes no corpo do artigo aberto. O operador não abriu a fonte, escreveu a resposta nem trouxe a aba para primeiro plano durante a execução.

O painel ainda exibia “Delivery not yet confirmed” ao retornar. A avaliação do objetivo, a presença do resumo no chat e a confirmação visual do recebimento são observações distintas. O componente de entrega exige interseção visível do corpo da mensagem e o host aguarda o recibo por até dez segundos. Não houve confirmação desse recibo no ensaio em segundo plano. A conclusão de 0.7 corresponde ao percurso de pesquisa, fonte HTML, resumo observado e permanência na aba vinculada. Os casos de tradução e PDF continuam com falha documentada.

Verificação local do candidato no macOS arm64: 599 testes do sidecar passaram, 14 foram ignorados, e 159 testes de oyvyo-core passaram. As quatro suítes TypeScript de runtime, intenção, chat e contexto de recuperação passaram em 549 testes na revisão do escopo de ferramentas. A compilação de produção e a verificação dos recursos do pacote final passaram. SHA-256 do sidecar empacotado: `f57adf415ad0802098376f947df06516d1f27d86f1b046e71bb6469973bdf241`. SHA-256 de app.asar: `db10f19245ccdc9a8e0e55bcaedc0873151185e22f557bc80868a402f322b7e3`. O pacote local está sem assinatura de distribuição.

### Pesquisa solicitada sem nova aprovação

Em 26/11/2026, o contexto do formulário passou a distinguir o tipo HTML do botão de pesquisa dos dados enviados. No formulário GET com papel de busca, o botão continua identificado como `submit`, com nome, rótulo, método e destino disponíveis para a política. O tipo técnico do botão deixava a palavra “submit” entre os campos do formulário e acionava a regra de operação sensível. No primeiro controle, após corrigir a classificação, o planejador digitou a consulta e propôs ir diretamente à Wikipédia antes de ver os resultados. A operação `navigate` pediu aprovação às 13h49min37Z e foi rejeitada pelo operador. O planejador passou a orientar o envio da pesquisa antes da escolha de uma fonte na página inicial do Google.

Na sessão `session-2026-11-26T13-54-33-136Z.json` do Oyvyo empacotado para macOS arm64, com OpenAI, o primeiro percurso autorizou automaticamente a digitação, o clique no botão de pesquisa e o clique na fonte. O objetivo foi confirmado às 13h56min49Z. Nesse controle, a seleção de outra aba durante a execução não foi comprovada.

O segundo percurso da mesma sessão começou às 14h01min57Z. O operador enviou o pedido de pesquisar “coala Wikipédia”, abrir o verbete em português e resumir habitat e alimentação com título e URL. Selecionou uma Nova Aba enquanto o agente trabalhava. Na barra lateral, a aba da tarefa passou de “Google” a “coala Wikipédia - Pesquisa Google” e depois a “Coala – Wikipédia, a enciclopédia livre”, enquanto a Nova Aba continuava selecionada. As três decisões foram `allow`: digitação às 14h02min12Z, tecla de envio às 14h03min28Z e clique no resultado às 14h04min33Z. Houve zero pedidos de aprovação e zero autorizações manuais nesse percurso. A avaliação confirmou o objetivo às 14h05min29Z e registrou a mensagem às 14h05min39Z.

Depois da entrega, o operador voltou à aba da tarefa. O chat citava o verbete [Coala – Wikipédia, a enciclopédia livre](https://pt.wikipedia.org/wiki/Coala) e descrevia a distribuição no leste e sul da Austrália e a alimentação à base de folhas de eucalipto. Esses pontos foram conferidos no artigo aberto. A interface ainda mostrava “Delivery not yet confirmed”. As avaliações dos efeitos intermediários da digitação e da tecla de envio foram inconclusivas, embora os resultados e a fonte tenham sido observados. O pacote usado tinha SHA-256 `e8e305604b9255666f9507cc717a39729c8c2967e006f464130ed951c946c64a` para app.asar e `ba02b4140a802a3fde8492d1ab8a6a1d5a00452596528d6a2650864979a97ed5` para o sidecar.

O controle Chromium verificou os metadados de um formulário de busca GET e de um botão com substituição para POST. O smoke completo parou posteriormente na exigência histórica de inicializar o Qwen embarcado, desativado nesta versão.

### Pesquisa sobre Opeth iniciada no Gmail

Na sessão `session-2026-11-26T13-54-33-136Z.json`, a primeira navegação do pedido sobre Opeth recebeu a decisão `mutating/ask` às 14h18min55s UTC, antes de ser executada. A avaliação seguinte foi invalidada três vezes, duas por mudança de atividade e uma por mudança de conteúdo. O agente suspendeu a tarefa sem abrir a fonte. Os eventos não identificam a alteração específica da caixa de entrada.

A política passou a tratar a visita pública solicitada entre origens como navegação reversível. Os testes do núcleo exercitam a saída do Gmail para a página inicial do Google, para os resultados de Opeth e para um terceiro domínio, além da abertura de um link por clique e por Enter. O teste de runtime altera o conteúdo de uma caixa de entrada simulada enquanto o agente planeja e verifica que a pesquisa é despachada sem pedir autorização. A dispensa de reavaliação se aplica à saída direta para a pesquisa independente do conteúdo da página e exige que o documento, a URL e a aba vinculada continuem válidos.

A reprodução completa do pedido sobre Opeth no painel da nova build, incluindo a escolha do terceiro resultado e a entrega do resumo, permanece sem confirmação.

### Generalização da navegação entre sites

Em 26/11/2026, a saída independente passou a usar a intenção classificada de pesquisar ou abrir uma fonte externa e a dependência da página de partida. O executor confere se a ação autorizada é uma navegação HTTP(S) direta. Uma alteração de conteúdo na origem pode ser irrelevante para essa ação. Um destino obtido de um link da lista continua dependente da observação, mesmo que o planejador proponha `navigate` no lugar de `click`. O planejador reconhece a continuação de uma busca pela digitação confirmada no campo ativo de um formulário GET de busca da mesma origem. A política também parou de atribuir um domínio externo a rotas relativas na Nova Aba.

Os quatro percursos de runtime começaram em uma caixa de entrada, na Nova Aba ou em um feed e terminaram em buscas com formatos diferentes e em uma página de acervo. Todos chegaram ao destino com a página de origem mudando durante o planejamento. Em dois controles com reordenação de resultados, o executor descartou a proposta de abrir o link antigo, tanto por clique como por navegação direta.

Em um perfil temporário no macOS arm64, o sidecar da build empacotada classificou dois percursos entre origens como `reversible/allow`. O ActionAgent executou ambos via CDP em janelas Chromium e o teste verificou as URLs finais e o conteúdo carregado. Um percurso abriu uma pesquisa no catálogo, o outro abriu diretamente a coleção de um museu. Páginas e respostas do planejador eram controladas localmente. O percurso completo com provedor real, terceiro resultado e resumo no painel do usuário continua pendente.

### Escolha do domínio e continuidade após esclarecimento

Na sessão `session-2026-11-26T17-50-56-157Z.json`, o painel perguntou como contar os resultados e qual domínio regional usar. Após “apenas os resultados orgânicos” e “tanto faz”, a primeira proposta de navegação recebeu `mutating/ask` às 18h20min20s UTC e a autorização foi negada às 18h21min20s UTC. O chat consultava o histórico ao classificar o pedido, mas entregava somente a mensagem mais recente ao executor.

A regressão de chat reproduz as três mensagens, inclusive quando o provedor insiste em pedir esclarecimento. Verifica o estado de espera no painel, a ausência de ações enquanto se aguarda resposta e o objetivo efetivo entregue ao executor. Um controle troca de assunto na última mensagem e verifica que o novo pedido não herda a autorização anterior.

Na build corrigida para macOS arm64, sessão `session-2026-11-26T18-27-53-818Z.json`, o teste no painel com OpenAI `gpt-5-mini` enviou o pedido original sem indicar domínio ou como contar os resultados. O agente digitou “Opeth” na Nova Aba e acionou a pesquisa. Ambas as ações receberam `allow`, e a barra de endereço mostrou `www.google.com/search?q=Opeth`. O percurso usou o buscador da Nova Aba e alcançou os resultados sem solicitar escolha regional ou aprovação. Na página de resultados, o controlador rejeitou três propostas durante o planejamento e suspendeu a tarefa às 18h30min24s UTC. A retomada explícita com “Continuar” também terminou em suspensão às 18h35min31s UTC. O agente não abriu o terceiro link nem entregou um resumo.
