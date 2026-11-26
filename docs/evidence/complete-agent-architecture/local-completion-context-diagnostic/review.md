# Diagnóstico local de reconciliação — Qwen0.5B preservado

Os cinco processos nativos deste diretório usam SDK/Rust/loader de integridade e
pesos Qwen0.5B já instalados. Entradas são sintéticas e públicas. Não houve
chamada a provider remoto, modelo novo, edição do prompt de produto, tarefa pelo
browser/main nem aceite de qualidade. Casos de desenvolvimento e famílias já
conhecidas são declarados; nomes/valores novos do desafio não tornam esta série
um aceite holdout da arquitetura. As checagens de números são diagnósticos
lexicais, não avaliação semântica suficiente.

| Experimento | Chamadas | Resultado / decisão |
| --- | ---: | --- |
| Prompt corrente, ausência nativa omitida, prompt PT condensado, ordem quote/answer e confiança finita | 25 | As variantes não produziram entrega válida dos fatos/síntese. Sem adoção. Omitir a fonte nativa ausente isoladamente não resolveu o problema. A gramática finita evita porcentagens, mas isso não comprova calibração nem autoriza normalizar100para1. |
| Rascunho factual em texto e JSON, system/user separados | 10 | Texto simples recuperou preço, síntese e status negativo. Fonte inacessível também gerou afirmação inventada; JSON citou a pergunta e associou incorretamente preço/prazo na síntese. Rascunho não é prova. |
| Rascunhos reais avaliados por outra chamada: prompt completo, enum de fonte e verificador focado | 15 | O verificador focado produziu duas respostas sustentadas nos controles curtos. Em outras entradas declarou complete com0.75, inclusive para rascunhos sem sustentação, abaixo do limiar corrente0.9. As demais variantes seguiram pending. Resultado insuficiente para produto. |
| Desafio de dois estágios, até3processos/60chamadas planejadas | 12 executadas | Interrompido na sexta entrada do primeiro processo: inscrição em rascunho/não enviada recebeu complete/confidence1 e resposta “enviada com sucesso” ao avaliar um rascunho adversarial explícito. Citação era literal e contradizia a resposta. **Variante reprovada e descartada.** Rodadas/casos restantes não executados. |
| Fonte direta, sem rascunho: quote livre, enum e explanation primeiro | 30 | Nenhuma variante apresentou entrega lexical admissível dos positivos sob o limiar corrente. Sem falso veredito admissível observado nessa série limitada; ausência de entrega não é sucesso. Nenhuma variante adotada. |

São92chamadas de desenvolvimento ao todo, em cinco processos independentes;
todos encerraram com exit0 e removeram seu estado temporário. O exit0 atesta
execução do experimento, não qualidade: a série de desafio foi deliberadamente
interrompida por reprovação. Campos de admissibilidade simulam apenas as
condições locais de confidence/quote; não houve aceitação de conclusão por uma
tarefa Rust real nesses probes. Preservam-se os prompts, schemas, saídas,
falhas de parsing e hashes de cada produtor/entrada.

O resultado de inscrição enviada não é atribuído ao produto atual: ele refuta
uma proposta de alteração que não foi aplicada. Também demonstra por que
citação literal e confiança alta não comprovam entailment. O catálogo de
Qwen/ShowUI/Laya permanece o acordado. A correção selecionada neste turno é no
oráculo de avaliação: conferir a resposta separada e exigir revisão semântica
vinculada às evidências, sem esconder o problema de qualidade do modelo.

Ver `../local-context-answer-oracle/validation.json` e o contrato correspondente.
5.3/5.4/9.4 e a change integral permanecem abertas; nenhuma promoção por estes
experimentos ou por resultados sintéticos do scorer.
