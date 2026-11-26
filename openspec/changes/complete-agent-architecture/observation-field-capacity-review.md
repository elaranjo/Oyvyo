# Capacidade da leitura bruta de campos

Incremento parcial de 2.6/4.7/9.2. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. O contrato tipado de expectativa permanece aguardando decisão.

## Problema e política

O leitor limitava texto renderizado e markup, mas retornava todos os campos e seus valores/metadados sem teto próprio. Selecionar vinte campos depois da sanitização não limitava a aquisição anterior nem o volume já entregue ao host. O código anterior retornou, no Chromium real, cinco conjuntos que excediam os limites agora fixados.

O leitor aceita até 4.096 campos, 65.536 unidades UTF-16 de strings por campo e 131.072 no conjunto. Todos os valores de string do registro entram na soma, incluindo nome, placeholder e demais metadados; não é somente um limite de `value`. O mesmo contador acompanha os roots de documento, iframe acessível e Shadow DOM visitados pela leitura. O próximo campo acima da contagem ou do orçamento lança um erro fechado antes de anexar seu registro ao resultado.

Excesso torna a observação indisponível integralmente. Não há prefixo apresentado como inspeção completa, avanço do planner, alvos ou exportação autorizados por esse prefixo. Os limites de texto/markup e as políticas de dados existentes continuam independentes. Os tetos são limites defensivos de aquisição, não uma baseline de desempenho: restringem a retenção de strings de campos a 128 Ki unidades UTF-16, preservando registros individuais até 64 Ki e uma contagem finita para metadados/objetos. A seleção posterior para contexto continua sendo uma etapa distinta.

## Evidência

Oito testes executam o `TASK_OBSERVATION` exato em um contexto VM com DOM de fixture. Três fronteiras positivas são preservadas: contagem, tamanho individual e tamanho total. Cinco casos negativos cobrem contagem, campo, conjunto, metadados e orçamento agregado atravessando outro root. Antes da correção, os cinco negativos falharam e os três controles passaram. Dois testes de runtime adicionais verificam que rejeição/indisponibilidade da leitura não admite observação no sidecar, não executa comando, não pede aprovação e não captura screenshot.

O produtor nativo repete os mesmos oito casos com textareas e Shadow DOM reais em mundo isolado do Chromium. Uma execução com a fonte anterior confirmou os cinco excessos aceitos. Três processos atuais recusam os quinze casos acima da capacidade e preservam os nove controles nas fronteiras. Não armazenam valores de campo nos relatórios, somente contagens/unidades e estado. São dados públicos sintéticos, sem modelo, tarefa completa de chat, ação, input OS ou dados do usuário.

Uma primeira rodada atual parou após o controle positivo porque o instrumento esperava a mensagem de erro atravessar a ponte do Electron, que a oculta. O erro exato passou a ser observado por um wrapper de teste dentro do contexto isolado, mantendo intacta a expressão do leitor. A rodada reprovada, o produtor anterior e sua limpeza estão preservados em `before-error-channel`. Dois erros de preparação do teste/instrumento também foram preservados: asserção sobre callback sem spy e execução abortada antes de criar o runner; nenhum é promovido a prova de produto. Todas as rodadas nativas supervisionadas terminaram antes da remoção de seus perfis, inclusive a reprovada.

## Limites

Somente o JS do runtime muda entre os 88 sujeitos compilados; Rust e os demais 87 permanecem iguais. Evidência de pacote anterior é histórica. O teto não limita o DOM mantido pelo browser, a alocação inicial de NodeLists, toda travessia de nós/roots, todos os custos de getters/estilos, strings temporárias nativas ou a memória total serializada dos objetos. Não se afirma que uma página adversarial nunca bloqueie o renderer. Esses custos e a matriz restante de lifecycle/privacidade continuam nos critérios abertos.

Uma página acima desses limites não recebe uma leitura parcial autorizadora; o agente declara indisponibilidade. Não foi implementado um novo fluxo de paginação de campos nem reduzido o critério completo de observação/consulta. Provas e hashes: `docs/evidence/complete-agent-architecture/observation-field-capacity`.
