# Atribuição de execução e efeito na recuperação externa

Incremento de 6.4. O status agregado de recuperação não comprova a origem de uma ação. No caminho ativo, resultado v2 exige estado operacional explícito. A API anterior conserva o contrato de compatibilidade; não serve como atestação de qualidade ou distribuição. Resultado operacional e avaliação de efeito procuram a tentativa pelo ID da ação, revisão, geração/fingerprint anteriores e perfil/aba atuais. Registros sem vínculo ou de outro contexto não são atualizados nem conferem crédito a uma estratégia externa. A tentativa precisa registrar strategy=external_recovery; resultado de ação local posterior não promove, verifica ou refuta uma proposta externa anterior.

| Evidência correlacionada | Consequência para a estratégia externa |
| --- | --- |
| Proposta aceita, aguardando consentimento | ProposalReceived; autorização ainda não representa execução |
| Resultado operacional succeeded/failed da própria tentativa externa | StrategyExecuted; não confirma efeito nem entrega |
| Resultado dispatched/unknown, tentativa ausente ou escopo incompatível | Não comprova execução externa; não qualifica verificação/refutação |
| Efeito confirmed, impacto nonblocking e sem ciclo de estado | Verified apenas quando a própria tentativa externa tem execução registrada |
| Efeito not_confirmed | Refuted apenas para a tentativa externa executada e correlacionada |
| Efeito uncertain ou efeito confirmado com impacto uncertain | Permanece StrategyExecuted, com resultado inconclusivo no ledger; não vira refutação nem falha de provider |
| Efeito confirmado com impacto impeditivo/adaptação ou ciclo de estado comprovado | A estratégia executada é refutada como caminho de progresso, preservando o efeito observado |
| Proposta externa encerrada por grounding indisponível ou alvo adiado antes do despacho | Requested, sem execução/refutação e sem aumentar falha de planejamento externo |

O sinal comum de efeito não confirmado continua preservando a tarefa e exigindo investigação independente, mas não decide sozinho qual estratégia externa deve ser refutada: essa atribuição pertence à avaliação correlacionada. Progresso local pode ser válido para a tarefa sem servir de prova de sucesso da estratégia externa. Os contadores existentes de planejamento externo não aumentam por uma estratégia executada ser refutada; eles representam falhas/rejeições de planejamento, não um contador exclusivo de erros HTTP.

Uma estratégia anterior executada/verificada/refutada não bloqueia uma nova investigação externa quando a política corrente exige recuperação, há provider configurado e orçamento. A barreira de efeito pendente continua impedindo nova ação antes da avaliação. O teste de integração após efeito incerto verifica uma segunda proposta externa independente sem inventar outra falha local para habilitar o escalonamento.

## Identidade de ação

IDs passam a usar sequência monotônica por tarefa e geração, sem depender do relógio. A geração sozinha e timestamps em milissegundos não distinguem duas propostas na mesma observação. A sequência não reinicia quando o objetivo é revisado; overflow é recusado sem reutilizar ID ou emitir proposta. Isso vale também para conclusão explícita. A proteção é da sessão em memória: o journal/restore de 7.3/7.4 deverá preservar uma identidade adequada e não restaurar aprovações/repetir ações incertas.

## Provas e limites

- Matriz de serviço com 360 combinações: fonte local/externa/ausente ou referências incompatíveis, quatro resultados operacionais, cinco combinações de efeito/impacto e dois estados agregados iniciais. Inclui avaliação antiga recusada antes do resultado válido, orçamento/objetivo preservados e ledger estrangeiro intacto.
- Integração com planner HTTP sintético: indisponibilidade local → proposta externa → consentimento explícito → resultado → efeito confirmado/não confirmado/incerto; negativa, descarte e adiamento permanecem sem execução. Efeito incerto admite nova investigação externa sem aumentar artificialmente falhas locais.
- Identidade não depende de tempo e recusa exaustão; revisão do objetivo não libera IDs já consumidos.

A integração usa respostas sintéticas, não qualidade de raciocínio de provider real nem efeito real no browser. O smoke nativo cobre os fluxos existentes com Qwen/ShowUI reais e planner/avaliador de fixture. 6.4 permanece aberta: ainda falta fechar toda a integração de contexto/imagem autorizada na recuperação e as transições de ciclo nos cenários completos. Diagnóstico/ledger, assistência, journal, qualidade real e distribuição permanecem nas suas tarefas. Nenhum contador, teste ou status aqui concede autorização de ação.

Incremento posterior: `recovery-evidence-contract.md` amplia a imagem de recuperação para efeito/entrega inconclusivos e avaliação visual indisponível, com testemunhas nativas e invalidação após nova avaliação válida. A matriz completa do ciclo e a separação de contadores de erro de provider versus rejeição de planejamento continuam em 6.4; a classificação dos contadores acima não é apresentada como contador exclusivo de transporte.

`recovery-counters-contract.md` acrescenta uma divisão própria e negociada de falhas de provider versus propostas rejeitadas no escopo de planejamento, mantendo o agregado e os limites anteriores. Propostas não executadas não bastam para esgotamento/ajuda e saídas inválidas não são diagnosticadas como indisponibilidade do provider. A integração do ciclo visual completo ainda conserva suas pendências de 6.4/4.7.
