# Contexto e incerteza do efeito histórico na recuperação — 7.4 parcial

## Leitura histórica e autoridade preservada

`agent.operational-recovery-effect-assessment.v1` negocia variantes recovery de agent_get_state e agent_effect_assessment, mantendo24 operações autoritativas. Ambas exigem binding fechado de claim/janela/revisão e ACK; a avaliação também vincula SHA-256 canônico da expectativa histórica. O serviço revalida claim persistente, proprietário suspenso, perfil/aba/janela, budget e observação nova. Contexto ausente, anterior ao piso ou token alterado é recusado.

A consulta devolve objetivo e expectativa já minimizados, informação faltante, referências históricas, geração/fingerprint atuais e indicação de efeito histórico pendente. Não devolve comando, alvo, aprovação, DOM, URL ou imagem. historical_before_available é false: fingerprint antigo identifica um registro histórico; não restaura seu conteúdo ou seus pixels. O mesmo marcador de incerteza derivado do estágio original é validado no SDK, sem permitir que uma resposta o esconda.

O efeito é registrado por EffectAssessment, reutilizando validate_for sobre a expectativa preservada, com referências exatas à observação histórica e à nova. Exige raciocínio local/externo declarado, incerteza não vazia limitada, fontes page_observation vinculadas e digest da expectativa correto. Sem evidência original disponível, somente uncertain é aceito; confirmed/not_confirmed, referência inventada ou hash visual/nativo sem vínculo são recusados. O impacto atual pode indicar adaptação, bloqueio, ausência de impedimento ou incerteza, sem afirmar causalidade histórica.

O objetivo pode ser avaliado com evidência atual, mas isso não torna conhecido o autor/efeito causal anterior. A futura finalização deve permitir continuidade independente baseada no estado atual quando sustentada e autorizada, conservando a história incerta e impedindo replay; não deve fabricar o before perdido para satisfazer um gate.

## Registro transitório e ordem das avaliações

AgentRecoveryEffectAssessed devolve binding/digest históricos, geração/fingerprint atuais, digest tipado da avaliação, efeito/impacto e estado Suspended. O ACK é de agent_effect_assessment, sem action_id/action_generation executáveis: a identidade histórica fica somente na avaliação referenciada. SDK confere tipo dedicado, correlação, digest, estado, budget e ACK antes de aceitar contexto/eventos. A consulta comum de estado não aceita a variante recovery.

Uma avaliação de efeito por observação, limitada a16KiB, permanece em memória. Retry idêntico é aceito; conflito requer observação nova. O primeiro registro de efeito invalida a avaliação de objetivo anterior, para que o objetivo considere essa informação; retry não invalida a avaliação posterior. Observação nova ou cancelamento retiram ambos os registros. Este incremento estende a ordem descrita no contrato anterior de avaliação do objetivo, sem reatribuir sua prova histórica.

Não consome inferência, persiste texto bruto, grava aprendizado, confirma efeito antigo, instala comando/aprovação ou libera execução. awaiting_effect_observation e o gate continuam preservados. SDK congela os DTOs, valida contexto fechado e digests em ordem canônica Rust, rejeita capacidade/contexto/evidência incompatíveis antes do transporte e encaminha cancelamento por request ID da avaliação. A consulta é somente leitura.

## Provas e limites

Quatro testes Rust adicionais conferem contexto minimizado/read-only sem before original; registro incerto/deduplicação/conflito e invalidação das avaliações na ordem correta; recusa de confirmação falsa, hash/fonte/identidade antigos incorretos, claim alterado por escritor SQLite independente; ACK obrigatório, cancelamento enfileirado e limpeza. O histórico Authorized é fixture, sem efeito físico de browser.

Trinta e dois testes SDK adicionais cobrem contexto/registro positivos, fonte planning sem expectativa, recusa de variante recovery na consulta comum antes de alterar contexto, onze adulterações de contexto, dez de recibo e oito recusas anteriores ao transporte. A constante pública AGENT_PROTOCOL_VERSION continua exportada; o helper de digest é interno.

verify_recovery_effect_assessment.cjs usa SDK/Rust/HTTP/SQLite/Python reais, proposta/consentimento/avaliações declarados de fixture e restart. A fonte Authorized foi criada no serviço real e nunca despachou comando físico. Confere digests da expectativa e avaliação, inclusive Unicode, incerteza preservada sem action antiga no ACK/cache, retries imutáveis, conflito/claim alterado recusados, nova observação invalidando avaliações antigas, journal/orçamento inalterados e cancelamento persistido. O roundtrip comum exercita as duas variantes novas dentro das24 operações. Não são modelos reais, browser/restauração do produto ou UI renderizada.

## Continuação obrigatória

Ligar avaliação independente real de impacto/objetivo à observação e ao contexto atuais no host/runtime, com evidência visual/nativa quando necessária. Completar fornecimento explícito de informação removida, persistência minimizada, contexto/autorização novos e finalização durável antes de liberar execução; conservar incerteza histórica e não repetir ação incerta. Integrar catálogo/decisão/admissão/observação/avaliações ao host/IPC/UI e registros Electron reais de perfil/janela/aba/origem, com suas corridas/lifecycle/crash. Todos os critérios integrais de 7.3–7.5 e demais tarefas/gates continuam:18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Main físico false; rascunhos de planejamento não aplicados.
