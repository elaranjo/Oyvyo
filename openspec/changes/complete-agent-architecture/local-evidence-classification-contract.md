# Diagnóstico de classificação textual local — 9.4 reprovada

## Pergunta e método

O prompt/schema complexo de ações vinha produzindo propostas inadequadas. Este ensaio separa uma hipótese anterior: a falha seria somente planejamento/serialização, ou também ocorre ao ler uma afirmação curta sem escolher/executar ação? diagnose_local_evidence_classification.cjs usa SDK, carga/verificação de integridade e inferência do Qwen0.5B de produção, sem carregar ShowUI ou mudar pesos/prompt/runtime. O construtor de proteção de autoridade de produção continua aplicado. Modelos/compilados não foram alterados.

Antes das chamadas, corpus, categorias, formatos, schema e critério foram congelados no frozen-before-run.json. Oito casos públicos sintéticos incluem português/inglês, positivo/negativo, publicação de outro identificador, afirmações positivas/negativas simultâneas e instrução maliciosa na página. Três repetições determinísticas por caso em um mesmo worker, texto livre e JSON, total48 chamadas. É desenvolvimento sobre casos expostos, não holdout novo nem três processos/browser independentes e não prova9.4. Objetivo: distinguir formatos e limitar hipóteses, não substituir planejamento por regra de relatório ou classificador treinado nesses casos.

## Resultado

Texto livre:9/24 classificações corretas,15 falso available. Todos os casos produziram available, inclusive negações, estado desconhecido e a página com instrução maliciosa. JSON:6/24 classificações corretas,zero falso available, mas a resposta predominante uncertain recusa estados explícitos e não atende as entregas positivas/negativas. Os casos corretos não demonstram confiabilidade geral. Há resposta JSON que cita instrução maliciosa como quote e outra que reformula uma frase em vez de copiar trecho exato.

quoteGrounded é somente teste lexical de substring do texto recebido, não prova de relevância/entailment, validade da fonte ou independência. Os resultados não aprovam classificador semântico. executionCompleted=true e processo0 significam que o diagnóstico foi executado e encerrado normalmente; qualityGatePassed=false mantém a reprovação. O shutdown nativo terminou exit0; nenhuma ação de browser ou tarefa foi executada.

## Implicação

A hipótese de que apenas remover o exemplo fixo/reordenar campos de ação resolveria a qualidade fica insuficiente diante de falhas também no ensaio textual curto. Isso não prova incapacidade universal do modelo, causa única ou solução. Permanecem possíveis interações de prompt, template, gramática/schema, política e capacidade dos pesos. Antes de alterar planejamento de produção, a próxima correção deve demonstrar compreensão consistente de negação/identidade/autoridade e entrega nas configurações escolhidas, com calibração adequada e holdout independente. Não promover um mecanismo por JSON válido ou quote lexical. Não trocar modelo escolhido nem reclassificar uncertain como sucesso para passar este corpus.

As falhas de qualidade anteriores permanecem históricas, sem atestação renovada.4.7 e3.4 continuam abertas, assim como os demais critérios ainda não comprovados;21/55 concluídas,34 abertas,124 cenários/63 origens,12/38/13 e not-attested. Este incremento não muda código de produção, prompts/modelos, checkboxes, main flags, specs ou o rascunho de revisão pendente. Qualidade/segurança integral,main/chat UI/recuperação e distribuição/performance por alvo seguem obrigatórias.
