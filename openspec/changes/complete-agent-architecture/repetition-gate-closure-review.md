# Conferência de conclusão do mecanismo 6.1

O critério original é implementar o gate genérico por ação/parâmetros/expectativa/requisito/estado material, bloquear antes do despacho no estado inalterado e admitir repetição com informação nova ou justificativa verificável, sem regras por site/widget. Não foi alterado. Sua avaliação não deve incorporar exigência de equivalência universal entre todas as representações possíveis nem substituir os gates de qualidade real de 9.x.

| Parte do critério | Implementação e prova atual |
| --- | --- |
| Identidade genérica | `repetition_gate.rs`: ação/parâmetros normalizados, chave semântica mais vínculo privado do Element; expectativa/requisito e estado material separados. Testes de aliases, URLs, parâmetros distintos, substituição equivalente e mudança de rótulo/valor/foco/geometry. |
| Estado material | Fonte textual, campos, estrutura, raízes e controles atuais; identidade de transporte/geração não é progresso. Identidade canônica de amostras PNG impede reencoding sem mudança de pixels de liberar replay. |
| Bloqueio antes de despacho | `generic_repetition_gate_prevents_dispatch_across_new_ids_but_allows_new_material_evidence`: seis papéis, IDs de coleta novos e proposta equivalente recusada antes do enqueue; alternativa segura admitida. A→B→A, reformulação de expectativa/requisito e capacidade sem eviction também cobertos. |
| Informação nova fundamentada | Avaliação textual separada com citações exatas anteriores/atuais e correlação; negativos para relógio irrelevante, fonte inventada, revisão obsoleta e contexto indisponível. |
| Evidência visual | `visual_retry_uses_only_the_exact_historical_pair_in_a_separate_native_request`: frame atual com modalidade antes indisponível e par exato validado contra testemunha privada; revisão separada, prova compacta e campos de autoridade proibidos. Região não altera coordenadas de execução. |
| Limites e recuperação | Histórico limitado a 4.096 identidades, oito contextos transitórios; sem eviction que permita replay. Falhas/cancelamento seguem política comum sem executar proposta nem gastar o passo bloqueado. |
| Independência de site/widget | As mesmas funções recebem todos os papéis no teste parametrizado; nenhum branch por site/widget foi adicionado para liberar/bloquear repetição. |

As provas de serviço usam planner/avaliador HTTP sintéticos. Elas estabelecem o mecanismo e suas barreiras; não provam acerto semântico de modelo real. Permanecem obrigatórios e abertos: diagnóstico/ledger completos (6.2), recuperação externa completa (6.4), assistência (6.5), avaliações reais/holdout e E2E (9.x), recursos e distribuição (10–11). As tarefas e os 124 ground truths não foram reduzidos; os 63 critérios transferidos mantêm sua classificação independente.

O relatório `docs/evidence/complete-agent-architecture/visual-retry-review/validation.json` identifica o candidato e os checks que sustentam esta conclusão. O fechamento desta tarefa não conclui a change.
