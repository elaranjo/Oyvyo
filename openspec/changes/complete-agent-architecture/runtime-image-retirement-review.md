# Aposentadoria de imagens no runtime e fonte física atual

Incremento parcial de 4.7/7.1/9.2. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. O contrato tipado de expectativa continua aguardando decisão. Esta revisão não promove a presença de um resultado isolado a fechamento de toda 4.7.

## Caminhos observados

O produtor deriva do ensaio de transporte visual existente e percorre Chromium, `runBrowserTask`, SDK, Rust e HTTP reais. Há cinco modos: par de frames, frame anterior explicitamente ausente, grounding, cancelamento durante avaliação e destruição da fonte durante avaliação. São três processos independentes por modo em cada um de dois backends: CDP e o callback de `capturePage()` do main, totalizando trinta processos aceitos.

O callback nativo é extraído por AST do `dist/main.js` congelado, sem reescrever seu corpo. A busca de aba é um adaptador controlado para a única view do ensaio. No backend nativo, observadores retornam os mesmos objetos e valores de `capturePage`, `resize` e `toPNG`, guardando somente WeakRefs dos wrappers `NativeImage` e dos `Buffer` produzidos. O controle positivo acontece enquanto `toPNG` ainda possui os objetos. Não se instrumenta o aplicativo do usuário ou uma sessão existente.

Os modos mantêm planner, capacidade, respostas de avaliação, grounding e consentimento como fixtures. Pixels e ação CDP são reais: um único clique muda o canvas público de vermelho para verde, e o HTTP recebe os bytes originais capturados. Cancelamento e invalidação precisam encerrar sem sucesso e sem segunda ação. Não há modelo real ou avaliador multimodal real neste ensaio.

## Detector e resultados

Cada processo captura um heap com a primeira imagem efetivamente retornada ainda pertencendo ao caller, outro após a tarefa e outro após o teardown. Há duas coletas explícitas separadas por passagem de event loop antes das capturas de aposentadoria. O backend nativo acrescenta um heap com Buffer/NativeImage ainda em uso.

O supervisor externo lê os PNGs públicos temporários e procura seus prefixos Base64 de 1.024 caracteres nas strings do heap. O controle positivo precisa detectar o prefixo da primeira captura bem-sucedida; todos os prefixos capturados precisam estar ausentes dos dois heaps posteriores. O prefixo é limitado pela truncagem de strings do snapshot V8; não representa toda codificação ou fragmento possível.

Resultado final: trinta controles Base64 positivos, sessenta snapshots posteriores sem os prefixos e quinze controles positivos de wrappers nativos. Todos os wrappers rastreados estavam ausentes após a tarefa e após o teardown. A busca nos arquivos regulares de perfil e diagnóstico não encontrou o PNG exato ou seu prefixo Base64. Heaps e PNGs brutos foram removidos pelo supervisor após derivar hashes/contagens e confirmar encerramento dos processos observados. Os recibos registram a limpeza de cada ambiente isolado.

O ambiente do filho usa somente variáveis declaradas, HOME/TMPDIR próprios, perfil novo e canvas público. A preparação não lê perfis ou pesos do usuário, não baixa modelos e não envia dados a contas externas. O GC e os snapshots impedem usar os tempos como baseline de desempenho.

## Guarda de escopo entregue

IDs lembrados de perfil/aba não provam que o transporte físico continua disponível. `BrowserManager.isAgentScopeCurrent` consulta conexão/target e, no adaptador Electron, WebContents vivo, debugger anexado e aba correspondente. É uma consulta sem reconexão ou autoridade de input. O runtime recusa observação quando essa guarda falta, retorna falso ou lança erro.

Avaliações e tentativas de provider também conservam a revisão de escopo, invalidando respostas depois de um desvio e retorno aos mesmos IDs. A guarda interrompe a chamada em voo e espera seu settlement antes de reobservar. A fase terminal deliberadamente sem página continua usando seu permit próprio; não recebe uma exigência de fonte física já encerrada.

Quatorze casos dirigidos reprovaram antes da implementação; nove dependiam da nova API de consulta, dois mostravam que uma resposta negativa/erro do host era ignorada e três exercitavam aposentadoria/revisão em avaliação. A versão final acrescenta a ausência da guarda: quinze casos dirigidos passaram. O fixture central declara explicitamente sua disponibilidade física simulada. A geração antiga não pode confirmar efeito; retomada válida com observação nova continua permitida na mesma tarefa.

## Tentativas preservadas

O piloto confirmou o detector. A primeira matriz tinha doze rodadas positivas e uma invalidação reprovada: o adaptador direto não tinha o provider de abas usado pelo main e o instrumento tentou destruir a mesma fonte novamente durante uma repetição de transporte. Esse resultado fica em `before-live-source-guard`, sem ser atribuído ao fluxo completo do aplicativo. Com o provider de abas do main, o caso anterior passou sem repetir a requisição; essa execução pré-guarda está em `before-scope-check`. A nova guarda dá uma verificação física explícita também a consumidores diretos e às avaliações textuais/revisões.

O primeiro ensaio do callback nativo devolveu `UnknownVizError` na tentativa inicial de captura e depois completou a tarefa. Os wrappers foram coletados, mas o instrumento havia associado seu controle Base64 à primeira tentativa, que não retornou imagem. O resultado é inválido e está em `before-first-success-control`. O controle final acompanha a primeira captura bem-sucedida; a falha não foi convertida em aprovação. Seu supervisor confirmou exit antes da análise falhar, e a limpeza posterior removeu os heaps temporários, com hashes preservados.

A primeira suíte completa revelou que o adaptador real do chat não encaminhava a nova consulta ao BrowserManager. Acrescentar a capacidade apenas ao fixture não resolveu a falha. O encaminhamento foi corrigido no produto, mantendo as assertivas de recusa de imagem. Os 58 testes do chat passaram. A matriz de trinta processos anterior à correção está em `before-chat-bridge`; a matriz final foi repetida com os três JS compilados atuais. Os ensaios nativos continuam sem percorrer a UI completa de chat.

## Alcance restante

Esta prova cobre strings e alcançabilidade dos wrappers JS rastreados, mais representações canônicas nos arquivos examinados. Não prova zeroização, memória nativa/GPU, fragmentos menores, codificações arbitrárias, toda concorrência/perfil, inferência real, UI completa de chat, pacote instalado ou outros sistemas. O produtor comprova encerramento do Electron e ausência dos descendentes observados; não registra o código individual de saída do sidecar nem substitui as provas de shutdown dos componentes.

Os JS de BrowserManager, runtime e adaptador de chat mudam entre os 88 sujeitos; Rust e os outros 85 permanecem iguais. Papéis/residência e filas dos modelos continuam com as provas próprias de componentes e modelos instalados; estes ensaios usam diretório sem pesos e não renovam essa prova. 4.7, qualidade real, lifecycle multiplataforma e distribuição mantêm seus critérios completos. Evidência: `docs/evidence/complete-agent-architecture/runtime-image-retirement`.
