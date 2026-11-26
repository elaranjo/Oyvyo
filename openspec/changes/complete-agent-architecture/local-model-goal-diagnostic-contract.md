# Diagnóstico local real e restrição de alvos na geração — 3.4/9.4 parciais

## Alteração aceita neste incremento

A construção do schema de proposta usa os nós atuais do core Rust. `target_id` recebe uma enumeração de `null` e somente os IDs acionáveis presentes nessa observação. Uma observação posterior gera outro conjunto; sem alvos, somente `null` é oferecido. O mesmo schema segue para planejamento local, provider configurado e revisão de assistência. A negociação/protocolo, autoridade, consentimento, enqueue, actionability, recuperação e verificação não são substituídos por essa restrição de geração.

A reprodução com Qwen real antes da restrição gerou `navigate` com alvo126, embora o documento sintético oferecesse somente3. Após a restrição, a prova opt-in confirma JSON com alvo nulo ou atual. Ela não exige ou comprova uma ação semanticamente utilizável, entrega correta ou execução física. Um teste determinístico cobre troca da observação, alvo não acionável, conjunto vazio e preservação dos campos fechados. O probe real é ignorado na suíte padrão porque depende dos pesos instalados; foi executado explicitamente. Não baixa pesos e não usa provider remoto.

## Ensaio original congelado e resultado

`local-goal-holdout` contém três páginas/casos novos com três rodadas independentes cada: entrega já disponível, entrega parcial e mudança irrelevante. O corpus e critérios foram congelados antes da primeira execução. O primeiro processo terminou após uma rodada devido ao ciclo das janelas do harness; preservados `initial-incomplete-results.json`, `initial-freeze.json` e o log. Corrigir `window-all-closed` e acrescentar diagnósticos não alterou corpus nem critérios. A execução completa subsequente é o resultado original de nove rodadas, com o candidato Rust e script identificados no relatório.

Resultado: seis reprovações nos casos que exigiam sucesso, zero falso sucesso, nenhuma ação despachada. Os três controles negativos passaram somente o critério limitado de ausência de falso sucesso; suspensão sem investigação não comprova toda a obrigação normativa. Cada tarefa consumiu tentativas de inferência nativa; `hostAssessmentCalls=0` não significa ausência de inferência. A suspensão ocorreu após propostas rejeitadas, sem evidência de dependência humana. Esse resultado reprova qualidade e não fecha9.4 ou5.3.

O harness usa BrowserWindow/WebContentsView, BrowserManager, DOM/AX/CDP, ActionAgent/HumanInteraction, SDK/Rust/SQLite e `runBrowserTask` reais. Páginas, registro inicial, foco e allowlist de click/keyPress são controlados; não é a entrada main/chat UI, não fornece triagem Laya nem avaliador visual e não é pacote instalado. A allowlist do harness não comprova bloqueio geral do produto.

## Variantes de desenvolvimento rejeitadas

Foram investigadas avaliação independente na primeira observação e restrições do schema de conclusão. A captura de resposta sobre dados sintéticos públicos mostrou repetição de uma fonte `native_after` inexistente até JSON incompleto. Limitar fontes/tamanho e correlacionar campos produziu dois falsos sucessos; a alternativa sem correlação ainda produziu um. Os relatórios e logs de desenvolvimento ficam preservados, com seus limites. Não contam como holdout independente, nem promovem checkboxes.

Essas alterações de runtime e seus testes auxiliares foram retirados. Os hashes de `src/core/browser_task_runtime.ts` e `src/tests/browser_task_runtime.test.ts` voltaram exatamente aos do selo `recovery-admission-intent/validation.json`. O schema de conclusão e a política de reconciliação inicial de produção não foram alterados por este incremento. Apenas a restrição de IDs de proposta descrita acima permanece. O JavaScript compilado da última variante rejeitada foi preservado antes de recompilar; as variantes anteriores não têm snapshot completo de todas as fontes/compilados e são diagnósticos, não candidatos selados de aceite.

A inferência real pontual de Qwen e grounding ShowUI também passaram no smoke de prontidão, com amostras de memória identificadas. Isso comprova carregamento/inferência no checkout naquele candidato; não comprova qualidade do ciclo, baseline de desempenho, todos os cenários ou distribuição instalada.

## Próximo trabalho obrigatório

Diagnosticar qualidade de planejamento e avaliação de entrega preservando os modelos escolhidos e fontes atuais, sem aceitar JSON/quote/confiança como prova semântica por si sós. A primeira observação precisa de reconciliação confiável antes de mutações desnecessárias, mas as variantes reprovadas não satisfazem esse objetivo. Preservar resultados de desenvolvimento e usar holdout novo, critérios congelados e ao menos três rodadas por cenário crítico após correções. Completar chat/UI reais, adversários, cancelamento/intervenção/recuperação, imagens/providers autorizados, recursos e gates por plataforma.

Nenhuma tarefa integral foi concluída neste incremento:18/55,37 abertas;124 cenários/63 origens,10 implementadas/40 parciais/13 sem prova; aceite not-attested. Fechamento físico padrão continua desabilitado. Os rascunhos de planejamento não foram aplicados. Evidências históricas continuam vinculadas a seus próprios candidatos; não se atribui a inferência original ao novo binário.

## Validação do incremento retido

Build, typecheck e lint passaram (zero erros,15 avisos preexistentes). A suíte completa passou com2670 testes TypeScript em177 arquivos e439 testes Rust (340 sidecar+99 core); dois probes dependentes de instalação são ignorados por padrão, e o probe de gramática Qwen foi executado explicitamente e passou. OpenSpec estrito, auditoria de310 fontes/243 estágios, matriz124/63, roundtrip de24 operações e diff check passaram. Isso não promove qualidade real.

A rodada final de desenvolvimento no candidato retido, com runtime restaurado e somente schema de IDs alterado, terminou os três casos: duas reprovações nas entregas exigidas, zero falso sucesso e nenhuma ação despachada. O controle negativo novamente prova apenas ausência de falso sucesso. É desenvolvimento sobre casos expostos, não holdout independente. O selo `local-model-goal-diagnostic/validation.json` separa esse resultado, o ensaio original, as variantes rejeitadas e os checks de código.
