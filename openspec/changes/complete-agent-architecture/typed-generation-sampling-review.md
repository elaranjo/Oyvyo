# Geração tipada com Qwen0.5B — viabilidade ainda reprovada

A tarefa 5.1 continua aberta. Antes de selecionar o novo contrato no planejador ativo, foram executadas propostas tipadas com o Qwen0.5B instalado, seu runtime nativo verificado e o schema real de typed_action_proposal. Não houve modelo alternativo, download ou execução de ação. A capacidade permanece desabilitada; não foi alterado o desenho aprovado.

## Método e resultados

Três casos públicos sintéticos, com critérios de referência definidos antes dos ensaios: mostrar o aviso Sinal disponível; marcar Modo claro; navegar diretamente para a URL pública indicada na tarefa. Cada variante executou três processos independentes, três chamadas por processo, com 512 tokens e temperatura zero. São propostas de desenvolvimento conhecidas, não holdout ou aceite de9.4. Os prompts não incluem os predicados de referência como respostas; a referência é comparada depois da geração.

| Variante | Chamadas reais | Referências correspondentes | Processos integralmente qualificados |
| --- | ---: | ---: | ---: |
| A: sujeito/predicado independentes | 9 | 0 | 0/3 |
| B: predicados compatíveis, sem coordenadas DOM inventadas | 9 | 3 | 0/3 |
| C: mesma compatibilidade e gramática de forma da ação | 9 | 3 | 0/3 |

A gerou coordenadas sem fonte visual, texto esperado misturado com a instrução, predicado documental para sujeito controle e URL tratada como texto a aparecer. O Host recusou a combinação inválida, mas aceitou propostas estruturalmente observáveis cujo critério não correspondia ao pedido: binding não prova relevância ao objetivo.

B corrigiu compatibilidade de sujeito/predicado/propriedade e proibiu coordenadas no schema que tem somente contexto DOM. Ainda permitia forma de ação incompatível com o comando. C reutiliza proposal_grammar, mantém apenas branches de decisões de efeito e de coordenadas nulas, e move $defs para a raiz para resolver corretamente refs dentro do envelope. Todos os tipos de predicado aprovados permanecem no contrato; não há regra por site ou resposta específica no schema.

Na variante C, checkbox passou nas três chamadas. Aviso e navegação reprovaram nas seis restantes: o modelo usou rótulos como valor de navigate, recusado pelo preflight nativo. Não houve inferência concluída como efeito confirmado, despacho, enfileiramento, avanço de passo ou conclusão de tarefa. A melhora estrutural não estabelece qualidade semântica, e não autoriza ativação.

## Limites e proveniência

As observações são fixtures admitidas por AgentService; checkbox recebe fato checked=false por uma nova observação real do serviço. Não há aquisição de browser/OS. O schema recebe somente nós DOM; não possui frame nem testemunho de coordenadas. A execução por ferramentas de grounding continua fora deste ensaio; retirar coordenadas dessa geração textual não remove seu suporte do parser ou do executor. A geração visual com testemunho adequado e a integração completa continuam pendentes.

Cada chamada usa ModelRuntime nativo e o Qwen0.5B original verificado. Depois da geração, prepare/bind usa AgentTask/Host, revalida contexto/política e só aloca ID quando válido; nenhuma ação é enfileirada. O modelo é descarregado ao final. O runner verifica hashes de fontes/teste/modelos/runtime e dos92 compilados do produto antes/depois de cada processo; registra os PIDs descendentes observados e sua ausência após término. Isso comprova os processos observados, sem alegar cobertura de descendentes que poderiam existir entre amostras.

Variantes A/B preservam resultados, fontes e executável de teste exatos. A variante C está nos arquivos trial-1..3.json/receipts.json. O teste amostral termina com erro101 quando os três casos não qualificam, intencionalmente; o runner coleta as três reprovações e não transforma exit101 em aprovação. A suíte determinística mantém esse ensaio marcado como dependente de modelo; seu estado ignorado na suíte padrão não apaga a reprovação real já executada. Um erro de variável de caminho durante o arquivamento foi corrigido antes de aplicar o schema seguinte; os resultados anteriores já estavam preservados e o comando não alterou os modelos.

O corpus de schema emitido pelo Rust e conferido por AJV preserva os17 positivos, expande negativos de14 para16 por incompatibilidades e acrescenta um caso recusado somente pela geração DOM (coordenadas sem testemunho). O parser continua aceitando coordenadas de outros caminhos fundamentados; não se apresenta o schema como autorização. A prova de geração não é transporte SDK/chat ou entrega de tarefa.

## Próximo trabalho

Integrar o contrato ao planejador com reparo dentro do orçamento existente e demonstrar a escolha de ação/predicado com o mesmo Qwen0.5B, sem afrouxar objetivos ou promover o schema a avaliador do objetivo. Completar conclusão/ajuda, registros privados/nativos/janelas, tentativa pendente, consumo, efeito/impacto, histórico e recuperação antes de anunciar capacidade. Repetir a matriz completa e os gates externos quando houver os meios.

Estado:33/55 tarefas,22 abertas;21 critérios implementados,29 parciais,13 sem prova;129 cenários/63 origens;not-attested. A ausência de qualidade observada mantém a etapa incompleta, sem encerrar a fila ou pedir troca do modelo. Nenhum clipboard, conta/cloud, assinatura, instalação, publicação ou commit.
