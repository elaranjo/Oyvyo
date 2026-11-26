# Adaptadores visuais: revisão integral de 4.4–4.6

## Correção e protocolo

A descoberta de capacidade não converte mais falha de autenticação/transporte/parsing ou orçamento esgotado em capacidade ausente. Erros fechados continuam erros;401/403/chave ausente recebem provider authentication failed. O SDK não grava essa falha como cache negativo. Saída efetivamente incompatível continua snapshot negativo. A regressão inclui orçamento1000ms com uma sonda de20ms: não há tempo suficiente para as demais sondas e a resposta é timeout, sem prova negativa de capacidade.

O teste nativo fixed_visual_native_protocol_discovers_authorizes_correlates_and_limits_attempts percorre Request validado, registro de cancelamento, handler AgentService e Response serializada para Anthropic/Gemini. Confere falta de consentimento/chave sem conexão,401 na primeira sonda sem retry, sondas PNG sintéticas, prova emitida pelo servidor e recusas por modelo/prova/perfil/política/consentimento divergentes. A avaliação leva dois PNGs distintos, contexto de objetivo/expectativa/histórico/revisão/geração e schema no formato nativo. Sucesso1 tentativa,503 seguido de sucesso2,401/404/JSON HTTP inválido1, texto parcial1 e cancelamento correlacionado não executam ação ou concluem a tarefa (Planning,step0). São variantes em um teste para dois providers, não avaliações semânticas reais.

O script verify_fixed_visual_sdk.cjs atravessa o SDK compilado e serve_stream real (leitor, fila, cancelamento, handler e escritor JSONL) em executável Rust de teste opt-in. Apenas credenciais e destino HTTP são fixtures; linhas humanas do libtest são removidas, envelopes de protocolo preservados. As três sondas interpretam pixels de PNGs sintéticos no servidor; isso comprova o contrato da prova, não inteligência de um modelo. Recebe par PNG original e contexto/schema,401 na descoberta sem frame/cache negativo, recuperação por nova chamada explícita, deadline em descoberta/avaliação, drenagem/ping, chamada posterior, abort sem texto privado, nenhuma ação e shutdown exit0.

## Fronteira do teste

visual_wire_fixture está somente em cfg(test), usa estado thread-local com guarda não Send e não altera variáveis de ambiente. O destino original precisa ser POST/HTTPS no host oficial do provider escolhido; só o Request privado muda para127.0.0.1. Chave sintética é selecionada apenas dentro da fixture. O SDK injeta uma chave canário diferente e o servidor exige a compilada para excluir fallback acidental. Sem override de URL/TLS/chave no RPC ou no binário release; sem alteração de certificados/OS ou chamada cloud. Marcadores ausentes no release e presentes no executável de teste foram conferidos. O hash do executável de teste é distinto do release e nunca é atribuído como prova de execução do release.

## Critérios dos adaptadores

| Critério | Evidência e limite |
| --- | --- |
| Payload tipado, objetivo/expectativa, par/proveniência, histórico limitado | Factories/normalização providers.rs;33 variantes wire anteriores; provider_egress.rs image_sink_accepts_only_bounded_assessment_context_not_a_conversation_archive; contexto/schema/par recebido no RPC novo; teste native executed_attempt_before_image_is_bound_by_native_transport_and_reused_only_as_retry_evidence. Frame witness é contrato próprio; não prova visão real. |
| Ollama auth/capacidade/retry/servidor lento/cancelamento | Testes nativos compartilhados, wire anterior e probe SDK/binário release/Ollama HTTP repetido no candidato atual. Respostas são controladas, sem inferência visual real. |
| Anthropic/Gemini auth/capacidade/saída inválida/retry | Matriz nativa específica descrita acima; extração de texto não executa conteúdo e parsing de domínio é independente no runtime. |
| Deadline global, conexões e cancelamento | SDK/serviço JSONL nativo com cada provider fixo; prova Ollama release; orçamento dividido entre descoberta e avaliação, HTTP fechado após drain/ping, abort de metadado fechado e exit0. Limites de harness não são baseline de desempenho. |
| Resposta obsoleta e nenhuma execução parcial | rust_sidecar_client.test.ts valida identidade e frames,21 variantes de prazo nos três providers; browser_task_runtime.test.ts cobre mudança de configuração/revogação/origem nos três providers e saída malformada/reparada. Colaboradores de modelo/browser são fixtures, política e descarte reais. |

## Fechamento e pendências

Os critérios de implementação/contrato de4.4,4.5,4.6 estão atendidos pela composição dessas provas;21/55 tarefas concluídas,34 abertas. As origens unify-agent-verification-and-recovery:5.3 e5.4 passam a implementadas no seu escopo específico:12/38/13. Não se fecha por isso avaliação independente completa5.2, recursos4.7, qualidade real9.4/9.5, UI/recuperação/lifecycle ou distribuição assinada/instalada. Autenticação/TLS reais contra conta do provider e raciocínio sobre páginas reais não foram executados. Aceite not-attested. Prompts/modelos/flags principais preservados; relatórios históricos mantêm seus candidatos. O rascunho de revisão de planejamento segue separado e não foi aplicado.
