# Tarefa em segundo plano com outra aba selecionada — 7.1 parcial

## O que esta rodada demonstra

O harness iniciou a aplicação Electron do checkout, o sidecar Rust, a UI/React, uma página local sintética e um servidor Ollama de fixture. O agente iniciou uma tarefa e ficou aguardando a resposta do planejador. Enquanto essa chamada estava pendente, a seleção mudou para uma segunda aba. A chamada não foi cancelada por causa da seleção; quando liberada, o agente executou um clique confiável na página vinculada à tarefa.

O recibo `PUBLIC_ACTIVITY_RECEIPT` apareceu na aba original, a segunda aba permaneceu em `Awaiting action`, a segunda aba continuou selecionada e a sequência de interação da página da tarefa não mudou. O coordenador não emitiu espera `task_tab_inactive`. Uma ação foi executada e o orçamento permaneceu em 1; o limite e a identidade da tarefa foram preservados. O processo encerrou com código zero e removeu seu perfil temporário.

## Evidência e limites

`results.json` registra `passed: true`, `acceptance: not-attested`, os hashes dos arquivos congelados, o alvo atual, o estado da tarefa e o encerramento limpo. `app-diagnostics.json` registra a ação/efeito no Electron e a identidade da aba. `fixture-prompts.json` contém somente a instrução e página sintéticas desta rodada. `result.png` preserva a captura final.

A tarefa terminou `suspended` após a avaliação de conclusão considerar a entrega pendente, apesar do recibo observado. Isso não é contado como sucesso de entrega e permanece um critério distinto de verificação/conclusão. Planejador, classificador, consentimento e avaliadores usaram fixtures; nenhuma inferência real, pacote instalado, input CUA físico, troca de janela ou retomada após intervenção humana foi demonstrada aqui. Portanto, este ensaio comprova apenas que a troca de aba não retargeteia a ação nem rouba foco; 7.1 continua aberta.
