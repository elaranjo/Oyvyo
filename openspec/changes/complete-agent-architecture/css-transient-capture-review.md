# CSS transitório durante aquisição de imagem

Incremento parcial de 2.6/4.7/9.2. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. A expectativa tipada continua aguardando decisão. Não substitui as verificações posteriores de finalidade, privacidade, escopo e entrega.

## Contraprova e correção

Um processo Chromium anterior atravessou o `BrowserManager.captureScreenshot` real com provider nativo. A fixture inseriu CSS contendo uma credencial sintética e uma área verde durante a captura e removeu as regras antes de devolver o frame. O manager aceitou exatamente os bytes capturados, mesmo com leitura anterior/posterior idêntica, época DOM zero, revisão de escopo igual, CSS restaurado e `imageBlocked=false` nas duas leituras. O bitmap confirmou a área verde; o estilo computado confirmou a fonte CSS. Isso demonstra a janela no componente de captura, sem afirmar envio pelo chat ou reconhecimento multimodal dos glifos.

O CDP emitiu quatro `CSS.styleSheetChanged` nesse ensaio. O [protocolo oficial CSS](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/json/browser_protocol.json) define esse evento para alterações decorrentes de operações do cliente; a prova local inclui mutação direta e execução por timer na página, sem comandos CDP de edição de CSS. Não se infere cobertura de toda alteração visual a partir desses eventos.

A captura agora habilita DOM/CSS, instala quatro listeners e arma a guarda depois da enumeração inicial e preparação dos overlays próprios. Mudança, adição ou remoção de folha e atualização de fonte aposentam o frame irreversivelmente, inclusive se o CSS voltar ao texto original. O proxy Electron expõe o domínio CSS pelo mesmo debugger físico já pertencente à tarefa. API ausente, falha de habilitação ou ausência de inscrição/remoção de listeners recusa a captura. Não há fallback para imagem não monitorada.

Os listeners são removidos após restauração dos overlays, inclusive em erro e cancelamento. Cancelamento não libera uma captura substituta enquanto a operação nativa anterior não terminou. O domínio CSS permanece habilitado durante a conexão; a guarda não desabilita o domínio de outro leitor. Não guarda texto CSS, payload dos eventos ou buffers adicionais: mantém nomes fixos, callbacks e um bit de invalidação.

## Sinal descartado após verificação

A primeira versão também invalidava `CSS.mediaQueryResultChanged`. A rodada nativa preservada em `before-media-notification-fix` passou em quinze processos e reprovou no primeiro controle CDP estável: o próprio `Page.captureScreenshot` emitiu três desses avisos durante sua preparação interna do viewport, sem mudança no documento, CSS ou estado observado. Esse aviso isolado não é usado como prova de alteração da folha. Dois controles dirigidos confirmam que ele não inutiliza frames estáveis, sem relaxar a rejeição de `styleSheetChanged`. A guarda não passa a provar mudanças reais de mídia só por ignorar esse sinal ambíguo.

A falha de compilação anterior ao ajuste do tipo do emitter foi preservada. O tipo instalado de Client declara `on`, mas não `off`; o código verifica os métodos de inscrição/remoção em runtime antes de usar a vista tipada. As fontes finais também foram comparadas aos componentes originais em teste dirigido e restauradas antes de compilar/rodar a matriz final; não houve processo nativo concorrente nessa comparação.

## Evidência final

Quinze casos novos: oito rejeições de evento de folha/fonte em provider nativo/CDP, duas recusas de monitor indisponível, um controle de enumeração inicial, um cancelamento com bloqueio de substituição, um proxy CSS real do adaptador e dois controles de aviso de mídia isolado. Treze reprovaram nos componentes originais e os dois controles de mídia passavam. Os 127 testes dos dois módulos passaram depois.

Dezoito processos Chromium independentes repetiram três vezes a matriz de dois backends e três situações: mutação direta, mutação por timer e estabilidade. Doze frames transitórios foram rejeitados e seis públicos preservados. Os pixels verdes e o estilo computado validam a fixture; os seis controles aceitos conservam o hash dos bytes nativos. As leituras públicas anterior/posterior continuam iguais, mostrando por que uma comparação de endpoints isolada não bastava. Perfis foram removidos após o encerramento dos descendentes observados. PNGs privados sintéticos não foram persistidos nem enviados a avaliador; relatórios contêm hashes e amostras numéricas.

O caminho CDP usa o comando original com wrappers de agendamento/observação, sem reescrever o manager nem alterar bytes retornados. O provider usa `capturePage` real. Não há modelo, conta, download, OCR, avaliador HTTP, UI completa de chat, pacote instalado ou prova de qualidade neste ensaio.

## Limites mantidos

A guarda cobre eventos recebidos enquanto armada durante a operação de captura/restauração. Não vincula atomicamente toda a observação anterior à publicação posterior; alterações antes da armação/depois da remoção, animações sem evento, recursos de mídia e alterações não emitidas pelo protocolo continuam exigindo proteção própria. Não cobre exportação PDF/HTML ou todas as plataformas, não prova retenção global de recursos e não fecha 2.6/4.7. CSS habilitado por conexão também não é uma nova baseline de desempenho.

Somente dois JS mudam entre os 88 sujeitos compilados, BrowserManager e adaptador; Rust e os outros 86 permanecem iguais. Evidência: `docs/evidence/complete-agent-architecture/css-transient-capture`.
