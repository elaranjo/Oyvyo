# Proposta tipada de ação — tarefa 5.1 parcial

A decisão aprovada segue na mesma change, com Qwen0.5B. O incremento introduz preparação e binding nativos de uma decisão de efeito `{action, expectation}`. O modelo não fornece action_id nem identidade de tarefa, revisão ou observação. O módulo não está selecionado pelo planejador de produção: a capacidade tipada continua sem anúncio até completar ator, SDK, runtime e recuperação. O caminho existente não foi convertido implicitamente.

## Comportamento implementado

O parser exige um objeto JSON completo e fechado, sem prefixo/sufixo, duplicatas, campos extras, arrays posicionais ou versão incompatível. Os campos nullable da ação são explicitamente obrigatórios e effect_dependency não tem default. Expectativa ausente, null, texto livre ou comando não é substituída por thought. Thought é explicação pública limitada/minimizada e pode descrever a operação; o predicado independente precisa passar pelo contrato e Host. Erros retornam códigos fechados sem reproduzir valores brutos do modelo.

A preparação exige suporte do par informado pelo chamador nativo, verifica cancelamento, ação corrente pelas regras da fila, política nativa e expectativa observável. O resultado mantém ação/predicado privados e é consumido pelo binding. O binding revalida política, contexto e estado anterior antes de comprometer o contador. Falhas, cancelamento, estouro ou observação obsoleta não alocam ID. Ask continua Ask: binding não enfileira, autoriza nem executa e não altera passo/orçamento de planejamento.

`AgentRuntimeCore::validate_action` compartilha preflight de alvo e recuperação com enqueue. A fila continua validando o comando, incluindo ferramentas nativas fechadas, destino HTTP(S), teclas e coordenadas; não foi criada validação permissiva alternativa. A validação isolada não consome fila ou budget.

O schema de geração cobre as quatro famílias de predicado e seus tipos fechados, sem campos de autoridade. Os testes exercitam 17 exemplos válidos de shape e 14 inválidos; AJV verifica o schema emitido pelo Rust e concordância nesses casos. Compatibilidade sujeito/predicado, contexto, autorização, literal privado e observabilidade continuam a cargo do parser/Host: conformidade com schema não concede execução. Isso não prova que o gerador llama.cpp aceita todo o schema ou que Qwen escolhe o predicado correto.

Completion e request_help permanecem decisões separadas com avaliação independente; este parser de decisões de efeito não os aceita como ações de efeito. Integração dessas alternativas no novo planejador continua pendente. Recursos nativos e referências privadas aparecem no contrato de geração, mas o Host ainda recusa sua vinculação enquanto faltam os respectivos registros; essa recusa temporária não é suporte funcional completo.

## Evidência e limites

Os testes usam AgentService/AgentTask reais com observações de fixture, incluindo nova observação recebida pelo serviço, recusa de política alterada, Ask, cancelamento de tarefa/solicitação, overflow, autoridade em cinco níveis, duplicatas e campos ausentes. Não há transporte JSONL, SDK, browser/chat, modelo ou ação nativa neste incremento. O selo em `docs/evidence/complete-agent-architecture/typed-action-proposal/validation.json` vincula resultados finais e fontes. As provas nativas anteriores permanecem históricas e não são renovadas pelo teste Rust.

O hello do release atual também verifica a capacidade de observação presente e a capacidade de expectativa ausente, sem tarefa ou inferência. O primeiro instrumento leu payload fora do envelope response; a falha está preservada e a leitura foi corrigida. O perfil de execução desse probe não tem diretório de banco disponível; hello não exige banco e não demonstra prontidão de persistência.

O primeiro ensaio de nova observação foi recusado porque a fixture omitia a evidência de aquisição exigida pelos nós nativos. A fixture foi corrigida para conservar a aquisição e alterar apenas a geração; a produção não foi relaxada. Um teste novo chamou observe_nodes, método inexistente; foi corrigido para process_dom_nodes. Ambos os logs reprovados são preservados. Somente o módulo novo foi formatado, com skip_children; nenhum outro fonte teve alteração incidental neste incremento.

## Próximo vínculo necessário

Ainda faltam selecionar este parser/schema nos caminhos local e externo com negociação real, transportar BoundExpectation no contrato ator/SDK/runtime, armazenar histórico mínimo sanitizado e verificar predicado depois da ação com consumo único. Repetição, recuperação, referências privadas e recursos nativos precisam preservar a mesma identidade e não herdar autorização. Depois, executar a matriz pelo SDK/chat/navegador e com Qwen0.5B real, sem relaxar os cenários reprovados.

Estado: 33/55 tarefas e 22 abertas; 21 critérios implementados, 29 parciais, 13 sem prova; 129 cenários/63 origens; not-attested. A tarefa 5.1 continua aberta. Nenhuma troca de modelo, escrita em clipboard, download, cloud, assinatura, instalação, publicação ou commit.
