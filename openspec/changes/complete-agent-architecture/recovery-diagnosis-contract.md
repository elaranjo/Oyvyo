# Ledger e diagnóstico de recuperação — mecanismo 6.2

## Registro e identidade

Cada tentativa aceita mantém hipótese/expectativa limitada, estratégia local/externa, correlação de tarefa/revisão/observação e resultados separados de operação, efeito/impacto e entrega. O campo opcional `evidence` acrescenta hash da operação normalizada, estado material, tentativa anterior e indicadores nullable de mudança material/visual. Ausência de fonte anterior não vira mudança comprovada. O novo campo não acrescenta URL, parâmetro de ação, cópia de texto da página, PNG ou fonte bruta da base; guarda apenas identidade/proveniência/hashes. Hipóteses/expectativas mantêm a sanitização existente; a privacidade integral continua no gate 2.6. O schema aceita registros históricos sem esse campo.

A hipótese textual não é chave de identidade nem contador. A identidade e o bloqueio histórico são do gate 6.1, separado do ledger recente. Reformular a hipótese/expectativa/requisito não remove histórico, reabre orçamento nem reinicia tentativas. O ledger explicativo mantém no máximo 32 registros; o cache transitório de justificativa mantém oito contextos e o histórico de repetição até 4.096 identidades sem eviction que permita replay. São três limites distintos, sem promessa de journal durável.

Rejeições/sinais da política comum têm um registro separado de até 32 entradas, com sequência acumulada por tarefa, revisão/geração, categoria tipada e rota em uso. Uma proposta bem formada recusada por falta de base preserva hashes da operação/expectativa, sem guardar seu valor ou corpo bruto. Saída sem estrutura não ganha hipótese inventada. Esse histórico é projetado no próximo pedido, inclusive numa chamada posterior; não é confundido com execução, efeito ou falha de provider. Limitar o resumo não zera sequência ou contadores.

## Diagnóstico entregue ao raciocínio

O planner recebe diagnóstico nativo, expectativa anterior, trecho da observação anterior do cache transitório e as tentativas mais recentes primeiro. Compara o trecho anterior à página/campos atuais; cache ausente ou contexto parcial são declarados, sem inventar conteúdo ou inferir ausência. O diagnóstico diferencia proposta sem execução, operação com efeito ainda não estabelecido, resultado de despacho desconhecido, efeito não observado, efeito incerto e efeito confirmado ainda sujeito à reconciliação da entrega. Seleciona a revisão atual e não atribui falha do objetivo anterior ao objetivo revisado. Evidência material diferente é identificada como informação a investigar, nunca como efeito ou entrega confirmados.

O resumo reserva até 1.250 bytes no contexto existente de 7.000 bytes, em vez dos antigos 320 bytes que podiam omitir tentativas inteiras. O alocador conserva um piso maior para diagnóstico/ledger, protege objetivo/política e mantém JSON de evidência bem formado. O resumo não substitui o histórico nativo: contexto parcial não libera repetição. Resumos excessivos declaram omissão em vez de inferir ausência. A razão da última rejeição entra no próximo pedido de reparo sem apagar o diagnóstico anterior.

## Base observável de alternativas

Antes de aceitar uma alternativa durante recuperação, o Rust exige fonte nativa atual:

| Operação | Base disponível |
| --- | --- |
| click/type/select | Controle atual existente e acionável; a verificação de edição/actionability/permissão completa continua nas demais barreiras. |
| key | Contexto focado único; teclas de inspeção de documento sem modificadores podem usar a observação corrente. Enter sem foco comprovado não é uma alternativa fundamentada. |
| navigate | Destino explicitamente presente no objetivo autorizado ou destino de controle observado atual. Confiança do modelo ou URL citada dentro de outro URL não criam base. |
| back | Navegação da mesma revisão com operação bem-sucedida e efeito confirmado no ledger; não se inventa histórico do browser. Ausência dessa fonte permanece limitação. |
| wait/scroll/visual_ground | Investigação limitada do documento atual. Não prova alvo visual, efeito, entrega ou disponibilidade de browser history. Grounding e execução ainda exigem suas fontes atuais. |
| finish | Citação da página atual; reconciliação final continua obrigatória e citação sozinha não prova entrega. |

A base guarda tipo, geração/fingerprint, referência numérica quando aplicável e hash da fonte. Não é autorização, avaliação semântica da relevância, garantia de sucesso ou coordenada de execução. Alternativa sem fonte segue a recuperação comum como proposta inválida, antes do enqueue; não consome passo de ação nem apaga contadores. Ações equivalentes continuam exigindo evidência nova e justificativa de 6.1, além dessa base.

## Provas e limites

O serviço com planner HTTP sintético recebe o diagnóstico real de uma tentativa com efeito não confirmado; propõe navegação inventada, recebe rejeição e depois propõe controle atual. O teste verifica os dois payloads recebidos, o motivo da rejeição, a persistência do ledger e contadores, e ausência de URL inventada no ledger. Após descartar a proposta nunca despachada, uma nova chamada comprova recepção do histórico de rejeição sem zerar a falha anterior. Outros testes verificam mudança sem progresso presumido, revisão antiga, resultado desconhecido sem replay, últimos registros após limite de 32 e parâmetros/hipóteses sem reinício de identidade.

Os testes de módulo cobrem destinos observados/autorizados e falsos vínculos por substring, foco ausente, controles inexistentes, inspeção corrente e hash sem dados brutos. O teste de prompt adversarial/observação grande continua verificando objetivo, contexto útil e limite de 7.000 bytes. Avaliações sintéticas comprovam contratos e encaminhamento, não qualidade real do raciocínio. Os gates de qualidade 9.x, recuperação externa completa 6.4, assistência 6.5, journal/restore e distribuição permanecem obrigatórios.
