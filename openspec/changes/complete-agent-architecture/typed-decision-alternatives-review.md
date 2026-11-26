# Alternativas do planejamento tipado — tarefa 5.1 parcial

O contrato de decisão agora distingue Effect(Prepared), CompletionProposal e AssistanceProposal. O envelope do modelo continua fechado: action e expectation são obrigatórios. Efeitos exigem predicado válido não nulo; finish/request_help exigem expectation:null explícito. Isso não é o campo typed_expectation da resposta ao SDK: nessa resposta o campo ausente continua omitido, e null explícito continua inválido.

## Garantias implementadas

prepare_decision exige capacidade do par informada nativamente e sinal de cancelamento, sem fallback para o parser legado ao falhar. Reutiliza o decoder fechado de ação/expectativa e, para efeito, o mesmo preflight, política, Host e binding consumível. A API prepare focada em efeito passa pela mesma fronteira e recusa as outras variantes, sem lhes atribuir binding.

Para concluir/pedir ajuda, exige contexto corrente de planejamento e reusa as verificações existentes de forma de finish/request_help. Não interpreta a presença de quote ou a afirmação de dependência humana como prova: retorna somente a proposta, com ID vazio, contador intacto, nenhuma fila, pending_action, conclusão, autorização, assistência ou transição para WaitingForHelp. O consumidor ainda precisa fazer checagem da evidência atual e avaliação independente pelo controlador, incluindo elegibilidade de assistência e orçamento. Uma proposta shape-valid pode ser semanticamente infundada; não se reivindica validação de objetivo ou dependência humana neste parser.

Campos de autoridade, duplicatas, wrappers adicionais, propriedades desconhecidas, nullable ausente, expectativa omitida e metadados de alvo/coordenadas indevidos são recusados. Finish/help não podem carregar predicado de novo efeito; ação de efeito não pode converter null em thought ou em uma decisão alternativa.

## Schema composto

decision_schema acrescenta alternativas explícitas de finish e request_help ao schema de efeito já existente, mantendo suas quatro famílias e restrições DOM. Hoista $defs para a raiz para que as refs da ação dentro do envelope continuem válidas. A expectativa null pertence somente às duas alternativas sem novo efeito. O schema de efeito isolado permanece disponível para seus diagnósticos; o consumidor do planejamento completo deve selecionar o composto explicitamente, sem tentar formatos diferentes após uma falha.

A fixture emitida pelo Rust exercita três decisões válidas e sete combinações inválidas, verificadas também por AJV. Nove testes novos usam AgentTask/AgentService e invariantes de estado, além das regressões anteriores de binding. Não são respostas geradas por modelo nem avaliações reais de conclusão/ajuda.

## Limites preservados

A nova fronteira ainda não é selecionada pelo loop de planejamento ativo. Falta integrar schema/prompt/parser e controle de reparo local/externo, transportar a tentativa vinculada para o runtime e completar verificação posterior, consumo, repetição, histórico, referências privadas/nativas e recuperação. Nenhuma proposta de conclusão/ajuda deste teste foi enviada ao serviço de avaliação ou ao navegador. A capacidade segue desabilitada.

A reprovação real anterior de Qwen0.5B (variante final3/9) permanece documentada e não foi substituída por esses testes de contrato. O schema composto ainda não foi avaliado com geração real. Manter Qwen0.5B e os critérios aprovados, sem apresentar o suporte de shape como qualidade ou aceite.

Resultados finais e hashes: docs/evidence/complete-agent-architecture/typed-decision-alternatives/validation.json. Estado33/55 tarefas,22 abertas;21 critérios implementados,29 parciais,13 sem prova;129 cenários/63 origens;not-attested. Nenhuma mudança de modelo, clipboard, cloud, instalação, assinatura, publicação ou commit.
