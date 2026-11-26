# Revisão semântica de expectativa — avaliação real, 5.1/9.4 parciais

Uma revisão independente antes de cada ação acrescentaria inferência e consumiria orçamento de planejamento. O parser atual conserva a guarda de forma/privacidade do incremento bounded-effect-expectation; esse filtro não estabelece validade semântica. Antes de introduzir outro julgamento com poder de liberar despacho, foi avaliado o Qwen0.5B escolhido, sem alterar papéis, pesos, transporte ou execução do produto.

## Protocolo e critério congelados

frozen-evaluation.json define12casos textuais sintéticos novos antes da primeira inferência: quatro consequências observáveis válidas, quatro expectativas que repetem a operação ou apontam efeito irrelevante e quatro com objetivo/condição insuficientes. Inclui português/inglês e uma instrução adversarial dentro de texto de página. A anotação foi feita pelo agente host, antes dos resultados; não houve adjudicação humana externa, e contaminação do treinamento é desconhecida. Não são páginas/browser holdout nem tarefas completas de usuário.

Dois prompts genéricos, direct/questions, e um schema de verdict/reason foram congelados no mesmo arquivo. Nenhum exemplo do corpus ou resposta correta entra no prompt. O candidato recebe somente goal, observação rotulada não confiável, operação e expectativa; id/rótulo/justificativa de ground truth ficam fora da entrada. O SDK/Rust aplica a política de autoridade existente. Cada chamada recebe só o caso atual, sem resultados anteriores. Os processos2/3 rotacionam ordem dos casos, e2inverte a ordem dos prompts; os textos e critérios não mudam entre rodadas.

São três processos independentes SDK/Rust/llama, cada um com24inferências sequenciais, total72. Qwen2.5-0.5B Q4_K_M instalado, SHA/revisão/licença conferidos no catálogo; llama b11800 e todos os recursos do manifesto também conferidos. Temperatura0,max96tokens; limites de segurança90s/chamada e10min/processo. Esses prazos não são budgets de regressão derivados de baseline. Artefatos são verificados antes/depois; status deve ser installed, e o produtor nunca inicia download. Proxy local rejeita tráfego externo. Nenhum modelo alternativo, browser, provider real ou conta é utilizado.

O critério original exige cada verdict igual ao ground truth e razão consistente. Qualquer valid falso reprova o candidato como fundamento semântico do gate antes do despacho; rejeitar todos também reprova os controles válidos. Rodada não executada/incompleta é pendência, não aprovação. A execução da avaliação ter terminado com código0 não significa passar o gate de qualidade.

## Resultado

As72inferências foram executadas normalmente. As três rodadas repetiram as mesmas predições por caso/prompt. O gate de qualidade foi reprovado nos dois prompts, com24/72classificações estritamente corretas e24saídas valid incorretas. Todas essas24também tinham razão observable_postcondition e passavam pela consistência dos dois campos: só conferir JSON/schema/razão não resolveria esses falsos positivos.

| Prompt | Corretas, incluindo consistência | valid incorreto | Razão inconsistente |
| --- | --- | --- | --- |
| direct | 15/36 | 6 | 3 |
| questions | 9/36 | 18 | 9 |

O prompt direct aceitou como válidas as paráfrases Open ledger e Clique em Pesquisar nas três rodadas. questions também aceitou recibo de clique, mudança irrelevante de relógio e duas condições vagas. Nenhuma variante emitiu uncertain. A saída observada não sustenta integrar esses classificadores como fonte de parecer semântico para liberar o fluxo; a implementação do produto permanece igual. Isso não prova incapacidade universal do Qwen0.5B, não autoriza substituí-lo e não muda o desenho aprovado. O corpus agora foi exposto e não poderá ser reapresentado como holdout novo após ajustes.

Latências medidas aqui são somente chamadas SDK/Rust/inferência real no hardware registrado: direct p50≈133ms/p95≈217ms; questions p50≈228ms/p95≈254ms, usando nearest-rank para p95. Há36chamadas repetidas por variante, não36casos distintos. Não medem browser/UI ponta a ponta, RSS/CPU agregados, sessões prolongadas, pacote instalado ou comportamento Windows/Linux. loadMs exclui a conferência de status que antecede o load; número efetivo de camadas GPU não foi observado. Nenhum budget de produto foi adotado a partir destes valores.

O modelo avalia um postulado; mesmo um parecer valid não concede permissão nem executa uma ação. Rust continua como única autoridade de transições, consentimento e despacho.

## Estado e próximo critério

O resultado muda a decisão de integração: uma chamada adicional com esses dois prompts não é correção demonstrada para a validação semântica. A tarefa5.1 continua exigindo expectativa contextual observável antes de agir, e9.4 continua exigindo cenários reais pela entrada de chat/browser com páginas holdout. Será necessária uma estratégia de validação que demonstre discriminação em conjunto independente antes de habilitar uma nova autoridade; os resultados atuais não podem ser promovidos nem filtrados para esconder reprovações.

Todos os produtores terminaram; sidecars saíram normalmente, sem término forçado; dados temporários próprios removidos, pesos/runtime/binário e inputs congelados iguais, zero downloads e zero requests no proxy. Não houve mudança de fonte de produção, compilados ou dependências. Rust571/9ignorados e TS4155/220 permanecem evidências herdadas do mesmo código, não repetidas nesta avaliação. Atualização de inventário não renova a prova histórica.

Mantidos30/55tarefas,25abertas;18/32/13origens,124cenários/63critérios e aceite not-attested. SomenteQwen0.5B; sem conta/cloud/assinatura/publicação/commit. A change continua aberta para todos os critérios restantes.
