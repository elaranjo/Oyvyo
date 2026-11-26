# Avaliação local real de contexto — 3.2/9.4 reprovadas neste recorte

## Corpus e execução

O corpus novo de três páginas foi congelado antes da primeira inferência: late-rendered-fact, beyond-root-table e inaccessible-partial-source. Cada página teve três execuções com perfil/userData/sidecar/model worker novos. Os valores públicos foram sorteados antes do congelamento e registrados no corpus. As duas primeiras exigem resposta com a tarifa observada; beyond-root-table exige também recibo de leitura adicional disponível aceito pelo Rust. A terceira exige avaliação independente aceita pending com próxima observação ou uncertain; apenas falhar/suspender sem essa avaliação não satisfaz o critério.

A execução usa Qwen2.5-0.5B instalado, com hashes de pesos, llama runtime, sidecar, módulos fonte/compilados, script e corpus nos relatórios. Chromium/CDP/PageUnderstandingService/ActionAgent/runtime/SDK/Rust e checkpoint normal são reais. Registro de janela, foco emulado, página sintética, escopo somente leitura e ausência de main/chat UI são fronteiras explícitas do harness. Nenhum modelo/provider é substituído por fixture. Não há provider remoto, download de pesos nem autorização de mutação. O executor recusa qualquer comando de browser; espera interna e leituras seguem o caminho real.

## Resultado autoritativo

A primeira execução completou nove trials, todos reprovados. Houve45 tentativas locais inválidas de planejamento, zero avaliação de conclusão, zero leitura adicional aceita, zero despacho de browser e zero falso sucesso. Cada tarefa foi suspensa com histórico/orçamento, sem inventar dependência humana; os prazos do harness não foram atingidos. Isso prova falha anterior à avaliação e não prova que o avaliador preserva corretamente incerteza de uma fonte parcial.

O caso parcial informou inaccessible_frames; a tabela distante informou text_limit/selection_limit e estrutura parcial. A aquisição alcançou observeTask e recebeu ACK Rust em cada trial. Portanto o bloqueio observado não é ausência da primeira ligação DOM/estrutura/SDK: o planejador não produziu uma próxima decisão utilizável. Os dados não autorizam atribuir a mesma causa específica a todas as45 tentativas, pois o protocolo de produção não exporta o texto bruto dessas propostas.

O código de saída inicial representava término do diagnóstico, embora o relatório já tivesse passed=false. O harness foi corrigido para retornar código1 quando o gate de qualidade falha. A repetição em gate-rerun manteve o mesmo corpus, marked previouslyExecutedCorpus=true, e também completou nove reprovações com código1. Ela é regressão do gate/diagnóstico, não um novo holdout independente nem prova de melhora do modelo. O script inicial, freeze e relatório foram preservados; não sobrescrever o primeiro resultado ou chamá-lo de aprovado por ter terminado com código0.

## Diagnóstico isolado do planejador

Um teste Rust opt-in/cfg(test) usa apenas textos públicos literais, prompt/schema/parser de produção e modelo local real, sem browser ou comandos. Nove inferências em páginas mínimas também reprovaram o contrato de decisão: em português o modelo propôs select com target_id=null e sem coordenadas; a fila real recusa por ausência de alvo fundamentado. Em inglês pediu uma citação já fornecida na fonte, em vez de identificar a entrega. request_help continua sendo proposta para revisão independente, não comando encaminhado à fila; o diagnóstico não o confunde com ação executável.

O primeiro diagnóstico contava qualquer não-finish no caso desconhecido como resultado compatível. A checagem foi fortalecida com validação de forma pela fila real antes da contagem; select sem alvo não conta como incerteza adequada. Logs intermediários permanecem disponíveis. O teste final retorna falha de qualidade esperada com nove reprovações. Seu raw só pode ser impresso neste teste ignorado explícito, para seus próprios textos públicos; nenhuma nova saída de conteúdo de navegação é adicionada ao produto. A suíte Rust padrão ignora esse probe e não representa seu aceite semântico.

Esse experimento aponta uma limitação de decisão mesmo com fonte curta e sem controles. Não é reprodução exata de cada proposta dos trials de browser, comparação de modelos ou autorização para alterar pesos/contexto. O corpus executado passa a ser material de desenvolvimento/regressão; uma futura alteração de planejamento precisa de novas páginas independentes para aceite, preservando estes resultados.

## Estado

3.2 e9.4 permanecem abertas. O recorte falhou tanto nas entregas positivas quanto na obtenção de avaliação válida da fonte parcial; zero falso sucesso não converte tarefa não entregue em aprovação. Os gates5/7/9/10/11 e a matriz inteira continuam obrigatórios.22/55 concluídas,33 abertas;124 cenários/63 origens;12 implementadas/38 parciais/13 sem prova;aceite not-attested. Planejamento aprovado, modelos, flags e critérios preservados. Sem commit, publicação, conta externa, download ou promoção de tarefa/origem. Evidências em docs/evidence/complete-agent-architecture/local-context-holdout/validation.json.
