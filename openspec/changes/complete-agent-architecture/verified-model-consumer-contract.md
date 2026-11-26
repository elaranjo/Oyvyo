# Consumidor exige integridade nativa — 4.7/10.1 parciais

## Fronteira de compatibilidade

RustSidecarClient.request exige models.verified-load.v1 antes de admitir/enfileirar/escrever model_load, model_chat, vision_analyze e agent_next_action. A verificação única no transporte público cobre também loadModel, chatWithModel, analyzeWithVision e nextTaskAction, com ou sem planner externo. O planejamento nativo pode executar revisão/retry local; exigir o gate para toda essa operação evita presumir que a configuração externa elimina uso local. A presença de models.qwen-chat/models.showui-vision, catálogo instalado ou protocol.v2 não substitui essa capacidade.

Ausência de capacidade produz erro fechado, sem serializar payload/causa do sinal e sem promover resposta/ACK/prontidão. Sinal já abortado continua AbortError antes da admissão. Não se cria fallback para loop antigo, download ou atualização automática. Hello/ping, estados, unload, cancelamento de pedido/tarefa/download e shutdown permanecem acessíveis; o browser não perde diagnóstico/limpeza porque um runtime é incompatível. Chamadas de provider textual independentes não passam por esse gate de pesos locais. Laya tem contrato próprio; esta capacidade se refere a Qwen/ShowUI e não prova integridade ONNX.

## Evidência e limites

Onze novos testes SDK: quatro transportes públicos, seis entradas de API incluindo planner externo e um caso de operações independentes/limpeza/pre-abort. Fixture compatível anuncia a capacidade; fixture incompatível a remove apenas no hello. Nenhum pedido protegido é escrito após recusa.

verify_verified_model_consumer.cjs executa o binário nativo atual com transformação declarada de hello, removendo somente models.verified-load.v1. Dez recusas antes do transporte, diagnóstico/cancelamento/unload/shutdown físico com exit0. Não é binário histórico nem prova de inferência antiga. A primeira tentativa passou as dez recusas, mas falhou na limpeza de download por não configurar diretório de modelos no harness; relatório e script exatos preservados. A prova final configura diretório temporário vazio e passa. Nenhum peso real é carregado/alterado por esse probe.

verify_local_model_load_cancellation.cjs confirma no candidato SDK atual e binário inalterado a capacidade presente: Qwen/ShowUI reais, worker observado durante carga, abort, ausência de prontidão/PID antes da limpeza, recarga/inferência na mesma conexão, tarefa não relacionada preservada, force e shutdown. Sem barreiras/respostas/modelos simulados ou limpeza emergencial. Não é prova de UI completa, qualidade semântica, corrida privilegiada de filesystem ou pacote instalado.

O gate do consumidor depende de anúncio honesto do produtor: não autentica binário/libraries, não protege um host antigo, não fornece imutabilidade e não substitui matriz de versões/pacotes por alvo. Staging/assinatura/instalação, todos os recursos/filas/writers/lifecycle, Laya/visão, main/UI/journal/retomada e qualidade real permanecem obrigatórios.18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Planejamento/flags preservados; resultados anteriores mantêm seus candidatos.
