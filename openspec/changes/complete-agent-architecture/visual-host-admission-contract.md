# Admissão visual limitada no host — 4.7 parcial

## Problema e mudança

EmbeddedModels.analyzeImage podia reter um número ilimitado de screenshots enquanto aguardava metadata/verificação/carga. O limite nativo de fila só se aplica depois da publicação no SDK/Rust; não limita essas esperas anteriores no Electron.

O host agora admite no máximo quatro chamadas visuais simultâneas, incluindo preparação e inferência. O limite é uma defesa de retenção, não um budget de desempenho medido. Antes de qualquer consulta/carga, exige imagem string não vazia de no máximo7MiB UTF-8 e prompt não vazio com no máximo16KiB UTF-8, os limites atuais de VisionAnalyze. São limites de entrada/quantidade; não comprovam um teto de RSS, pois strings UTF-16 e cópias/decodificação têm custos adicionais. Não há validação nova de formato PNG nesse ponto; o SDK/nativo continuam responsáveis pelo seu contrato.

A vaga é liberada em finally, inclusive por erro de preparação/modelo e cancelamento. Abort em inferência não libera a vaga antes da reconciliação SDK da chamada; a resposta tardia continua rejeitada. Nenhuma fila adicional acumula imagens fora do limite. warmup sem imagem permanece separado; visão continua sob demanda, com posse por tarefa/painel e descarte de contexto inválido. Sem alteração do Laya, prompts, modelos, flags ou autoridade de efeito.

## Verificação

Oito novos casos em embedded_models.test.ts exercitam quatro preparações bloqueadas, rejeição da quinta antes de metadata, abort de todas sem load/inferência e readmissão; entradas vazias/excessivas, inclusive UTF-8; retenção da vaga durante cancelamento em voo e preservação de outra tarefa; falha nativa, unload forçado e readmissão. Os serviços nativos são colaboradores de teste; isso é prova do host, não inferência ou medição de memória. Respostas de fixture são auxiliares e não concluem tarefa.

O probe verify_local_model_cancellation.cjs é reexecutado com o JS recompilado e o mesmo binário nativo, Qwen/ShowUI/llama reais e imagem/prompt públicos sintéticos. Seu relatório próprio delimita cancelamento, reutilização e shutdown; não é o teste de saturação, qualidade visual, UI real ou pacote instalado. Resultados só valem quando passed no relatório e os hashes conferem.

A execução configurada passou: processamento real observado antes de abortar Qwen/ShowUI, nenhum output aceito, reutilização sem recarga, tarefa não relacionada preservada; EmbeddedModels manteve a concessão concorrente, cancelou Qwen em fila/em voo e ShowUI por unload forçado. Todos os workers próprios saíram antes da limpeza do cliente; shutdown em inferência terminou com exit0 e nenhuma limpeza emergencial. Tempos registrados são observações do harness, não baseline. A primeira tentativa parou antes de carregar pesos com model integrity service unavailable por falta de OYVYO_MODELS_DIR; relatório e script preservados. A nova execução configurou explicitamente o diretório instalado e o llama-server conferidos; não houve mudança de pesos ou bypass de integridade.

## Pendências preservadas

4.7 permanece aberta até a matriz integral de Laya/painéis/perfis/lifecycle, filas/quotas nativas, processos descendentes, buffers em todas as fases e sessão prolongada. Este limite não prova eliminação imediata de memória pelo GC nem isolamento/justiça por perfil. Também continuam qualidade local reprovada, avaliação visual real9.5, recuperação/main/UI e distribuição/desempenho nos três alvos.21/55 concluídas,34 abertas,124 cenários/63 origens,12/38/13 e aceite not-attested. Históricos mantêm seus candidatos; planejamento pendente não aplicado.
