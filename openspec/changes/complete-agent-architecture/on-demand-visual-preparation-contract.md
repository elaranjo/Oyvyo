# Preparação visual somente por demanda — 4.7 parcial

Abrir/reabrir o painel textual não pede metadados nem carga do ShowUI, mesmo
quando o status installed já está em cache. setChatOpen conserva as capacidades
já carregadas e os controles de inatividade/posse, mas não inicia outra carga.
Pedidos reais de imagem continuam preparando ShowUI com os mesmos limites,
controllers, sinais e ownership. Laya permanece independente e residente.

A série nativa do bundle anterior aprovou duas rodadas e reprovou a terceira.
O timeout de classificação precedeu initializeReasoning; a amostra OS mostrou
o thread principal do sidecar em ModelRuntime::load_verified. A abertura do
painel podia iniciar a preparação ShowUI quando seu status já estivesse em
cache, ocupando esse actor antes de uma conversa textual. Esse caminho viola
visão sob demanda e foi removido. A amostra não mede toda causalidade, consumo
ou fairness do actor; a arquitetura nativa serial permanece uma limitação dos
outros critérios de 4.7/10.8.

Os testes agora exigem ausência de carga antecipada com metadata instalada,
prontidão Qwen sem carga visual concorrente e carga ShowUI após pedido de imagem.
A antiga corrida de finalizador de warmup deixa de existir; os testes de pedidos
reais/cancelamento permanecem. O probe nativo de preparação foi atualizado para
abrir/fechar/reabrir painel com cache instalado e conferir a classificação barata
preservada. Continua verificando cancelamento antes da resposta de metadados,
nenhuma carga tardia/imagem após abort, espera da carga despachada e preservação
de tarefa não relacionada. Os barriers do probe continuam explicitamente fixtures.

Uma nova cópia do pacote é construída para esse código. Só app.asar e Info.plist
mudam em relação ao bundle anterior; executáveis/runtimes nativos são idênticos.
A série native-fixed força metadata visual installed ANTES da abertura do painel,
usa perfis/processos novos e congela o produtor/candidato. As falhas da série
anterior native-final ficam preservadas, sem repetir até ocultar uma reprovação.
Ver macos-packaged-agent-runtime-review.md e o selo correspondente.

O incremento não torna ShowUI um avaliador semântico de pixels, não troca pesos,
não muda consentimento e não conclui os limites globais de fila/CPU/memória ou
qualidade. A tarefa 4.7 permanece aberta. O fechamento eventual de 10.2 precisa
ser conferido pelo escopo de build/inferência nativa do pacote; assinatura,
instalação limpa, outros sistemas e release continuam com gates próprios.
