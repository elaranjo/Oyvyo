# Proposta de conclusão separada de expectativa de mutação — 5.3 parcial

## Correção de produção

parse_action_response validava finish como se fosse uma operação que modifica a página: has_distinct_expected_effect exigia termos novos no thought em relação a value. Uma justificativa que repetia corretamente a citação podia ser recusada como tautologia antes de chegar à avaliação de entrega. O counterexample público real apareceu no diagnóstico de geração, não na interpretação final do produto.

finish agora tem contrato próprio de proposta: citação com pelo menos três caracteres, justificativa não vazia e ausência de target_id/x/y. A justificativa pode repetir o fato citado. O handler atual ainda exige citação da observação corrente e não converte o parse em conclusão; mantém pending_completion_proposal e entrega a proposta à avaliação independente. Ações de browser continuam precisando de expectativa observável distinta; request_help conserva validação e revisão próprias. Nenhuma autorização/avaliação, esquema de geração ou prompt de produção foi afrouxado ou substituído.

Dois testes novos conferem a forma da proposta, alvos/coordenadas/citações/justificativa inválidos e manutenção da regra de mutação; o teste de serviço usa planner de fixture com thought=value, recebe finish esperado sem expected_outcome e permanece Planning, step_count0, pending_completion_proposal presente, pending_action/goal_reconciliation ausentes. A prova SDK/binário nativo repete a correlação positiva e uma citação ausente: nenhum caso completa ou executa passo; cancelamento e shutdown exit0 passam. É contrato com planner simulado, não qualidade real.

## Diagnóstico real preservado e reprovado

O novo teste opt-in real_local_proposal_contract_and_decision_diagnostic usa quatro casos públicos sintéticos em inglês/português, positivo/negativo, três chamadas determinísticas no mesmo worker. Reutiliza construtor de prompt/schema/parser de produção; seu carregador de teste não exercita os gates de integridade de produção. Não executa browser/autorizações/avaliações de entrega, não é holdout novo nem rodadas independentes de processos. Casos e predicado esperados ficam definidos antes das chamadas no código do teste.

Baseline:0/12 propostas satisfatórias, todas copiando thought do exemplo fixo. Retirar exemplo, repetir tarefa ao final e isolar contexto compacto:0/12 cada. Gerar thought antes da decisão com prompt de produção:0/12; com contexto compacto:0/12 antes da correção e3/12 após. Uma proposta válida de fato publicado deixou de ser recusada pelo parser, mas demais decisões continuam ruins, incluindo finish com citação negativa ou irrelevante e assistência sem contribuição humana. Parse válido nunca é prova semântica. O gate opt-in continua FAILED (21/24 no experimento atual), sem promover prompt/ordenação/contexto experimental ao produto.

O teste permanece ignorado por padrão porque exige pesos/runtime instalados e registra textos apenas de seu próprio corpus público. Logs incluem prompts/schemas/respostas sintéticos para localizar falhas; não habilitam diagnóstico bruto de usuário no runtime. Primeiro filtro cargo incorreto executou0 testes: não é prova e foi substituído pela execução com nome exato real_planning_tests::. Todos os resultados são desenvolvimento sobre casos expostos, não aceite9.4.

## Estado e obrigações restantes

A correção do parser não resolve reconciliação confiável da primeira observação, decisão semântica, entrega de síntese, qualidade do modelo, UI/retomada, recursos e distribuição. Preservar modelos escolhidos, matrizes e ground truths; não promover as variantes experimentais nem reduzir requisitos para acomodar os erros.18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Specs/planejamento/flags e relatórios históricos preservados.
