# Evidência visual na recuperação além de grounding

## Negociação e motivos tipados

`agent.recovery-evidence.v1` amplia o envelope `recovery_image` com `reason` opcional. Ausência ou `grounding_unavailable` conserva o contrato anterior; o SDK omite o motivo padrão na transmissão para preservar clientes/sidecars antigos. Os novos motivos exigem a capacidade negociada. Motivos desconhecidos são recusados antes do transporte.

| Motivo | Testemunha exigida pelo Rust |
| --- | --- |
| grounding_unavailable | Última tentativa da revisão atual encerrada por grounding indisponível antes do despacho. |
| effect_inconclusive | Última tentativa com resultado operacional registrado e avaliação correlacionada cujo efeito não é confirmado ou impacto não é nonblocking. Resultado desconhecido permanece desconhecido; a imagem não comprova execução. |
| goal_inconclusive | Reconciliação da revisão atual incerta, ou pendente com requisito de observação. Entrega completa ou próximo requisito apenas de ação não fornece essa testemunha. |
| assessment_unavailable | Falha correlacionada de avaliação proativa registrada pelo Rust, ou proposta de finish encerrada por avaliação indisponível. |

A referência da testemunha não pode estar no futuro. Na mesma geração, o fingerprint deve coincidir com a observação aceita. Revisão/escopo atuais, estado Planning, ausência de ação/efeito pendentes, limiar nativo de recuperação, orçamento, consentimento e prova do modelo efetivo continuam obrigatórios. Um motivo informado pelo host não estabelece a testemunha, concede egress ou força escalonamento.

## Demanda no adaptador

O runtime só solicita os novos frames quando a avaliação já entrou no ramo visual (triagem ou escalonamento conservador após evidência estruturada insuficiente) e continua inconclusiva. O resultado aceito pelo Rust precede essa solicitação; avaliação obsoleta não serve de confirmação. Intervenção durante efeito não ativa o motivo de efeito. O vínculo do ramo visual é interno ao adaptador, sem campo novo no contrato de avaliação transmitido.

A imagem é recapturada da página corrente e passa pelas mesmas guardas de conteúdo sensível, perfil/aba, revisão, estabilidade, dimensões, bytes, política e cancelamento. Sem capacidade/consentimento/prova, não é anexada. O caminho textual continua disponível; não se instala outro modelo ou torna visão obrigatória em toda tarefa. O planner recebe o corrente; anterior opcional continua exclusivo da revisão de repetição e sujeito à testemunha histórica de `visual-retry-review-contract.md`.

Uma avaliação válida posterior invalida a testemunha anterior de avaliação indisponível no Rust. O runtime também remove a demanda de objetivo/avaliação antiga quando a nova avaliação fornece um próximo passo estruturado suficiente, evitando capturar imagem por motivo já superado.

O motivo só amplia quais estados de recuperação podem sustentar a análise. Não transforma imagem em comando, não descarta a incerteza anterior e não confirma efeito/entrega. O par continua transitório; não entra em observações, ledger ou logs de diagnóstico como PNG.

## Provas e limites

O serviço nativo executa os três novos motivos com servidor HTTP sintético: sem testemunha e com testemunha futura, revisão incompatível, fonte divergente ou sucesso já confirmado, recusa antes de inferência; com fonte correspondente, o PNG original chega ao modelo efetivo. Testes existentes conservam guardas de consentimento, capacidade, pausa, orçamento e integridade. SDK cobre motivos válidos, desconhecido, capacidade ausente e motivo legado omitido no wire. O runtime cobre os três acionamentos sem grounding, negação de consentimento e falta da capacidade nova.

Isso é um incremento de 6.4/4.7, não conclusão dessas tarefas. Ainda é necessário fechar a matriz integrada solicitado/proposto/autorizado/executado/verificado/refutado/indisponível para todo o contexto aplicável, a separação de falhas de transporte/provider versus rejeições de planejamento e os gates originais de qualidade real, cancelamento/recursos e distribuição. O servidor sintético não comprova julgamento causal de provider real. Os 124 cenários congelados permanecem inalterados.
