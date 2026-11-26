# Próxima etapa obrigatória de5.1

Adoção autorizada pelo usuário; não perguntar novamente. Qwen0.5B preservado. Não repetir o produtor native-clipboard-os, cuja restauração falhou. Não modificar diretórios de evidência já selados.

- Implementar Host de observable_expectation.rs com observação/proveniência atuais do ator e projeções públicas de controles/recursos, não callbacks concedidos pelo modelo. Conhecimento/refs privados pertencem ao registro efêmero do host.
- main.rs: parse_action_response e chamada effect_expectation::for_action perto de1912 ainda usam texto livre. Migrar apenas com contrato negociado e proposta tipada explícita; não preencher sujeito/predicado a partir de thought.
- core/types.rs ActionExpectation e o pending_effect_expectation do serviço precisam transportar vínculo tipado mantendo correlação/consumo único e avaliação independente. Ação só recebe ID após validação; ACKs não podem promover campo desconhecido.
- SDK rust_sidecar_client.ts: contratos/schema/ACK/hello e isBrowserActionPayload precisam fechar o payload tipado antes de publicar contexto/eventos. Runtime browser_task_runtime.ts ainda guarda expectedOutcome textual perto de2963: migrar sem perder evidências/impacto, dependências, retry/ledger/orçamento.
- Histórico/checkpoint/operational_task.rs e restauração devem conservar só metadados/predicados públicos, sem restaurar aprovação ou converter texto antigo em predicado. Referência privada sem host atual exige reentrada.
- Somente então anunciar agent.typed-effect-expectation.v1, rebuildar e provar protocolo/SDK/chat/browser com candidatos congelados; reexecutar qualidade real local com o mesmo Qwen0.5B.16 testes de núcleo e134 testes core não encerram5.1.

Estado:33/55,21/29/13,129cenários (124anteriores+5novos),63origens,not-attested. Módulo não integrado ao ator/SDK/runtime e capacidade não anunciada. Clippy core tem erro preexistente native_tool_observation.rs:84; Rust tests614positivos/9ignorados,TS4746/235passam.89compilados antigos/release permanecem inalterados,sem release novo.
