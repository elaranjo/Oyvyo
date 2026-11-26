# Retomada após intervenção por estágio — 7.1 parcial

## Matriz executada

Quatro ensaios independentes executaram o main Electron do checkout, UI/React, Chromium, sidecar Rust, journal SQLite e servidor Ollama fixture. Cada ensaio inseriu um evento de teclado confiável por `WebContents.sendInputEvent` na página associada à tarefa enquanto a operação correspondente estava pendente.

| Estágio | Evidência da invalidação/retomada | Resultado posterior |
| --- | --- | --- |
| Planejamento | A chamada pendente foi cancelada; a mesma tarefa reobservou, planejou de novo e realizou uma ação | Tarefa suspensa após avaliar a entrega como pendente |
| Despacho de ação | A ação em voo foi invalidada antes do efeito; o alvo original não recebeu o clique obsoleto; a mesma tarefa planejou e despachou uma nova ação | Tarefa suspensa após a avaliação de conclusão |
| Avaliação do efeito | A avaliação pendente foi encerrada, uma observação mais nova foi aceita e não ocorreu nova ação | Efeito confirmado; tarefa suspensa depois na reconciliação de conclusão |
| Avaliação de conclusão | A avaliação pendente foi encerrada, uma observação mais nova foi aceita e o resultado antigo não foi publicado | Tarefa suspensa depois da reavaliação/reconciliação |

Nos quatro relatórios, o `task_id` se mantém, `user_assisted` passa a verdadeiro, a geração de observação avança e os limites de orçamento permanecem. Cada execução registra `passed: true` para a propriedade parcial do respectivo estágio e `acceptance: not-attested`; o código zero não representa a entrega do objetivo original. Em todos os casos o checkpoint final ficou suspenso, então o agente não declarou a tarefa concluída. O relatório de cada cenário inclui estado/checkpoint, hashes congelados, eventos sanitizados e entrada de provider sintética.

## Fronteiras da prova

A intervenção foi injetada pelo harness no WebContents; não foi input manual do SO/CUA. Provider, julgamentos, aprovação e resposta do modelo foram fixtures em uma página `localhost`. Não cobre pacote instalado, inferência real, troca para uma segunda janela durante a intervenção, todos os tipos de mutação/gesto nem aceite completo de produto. A suspensão após a reconciliação é registrada como limite distinto; esta bateria atesta invalidação/retomada da mesma tarefa, não entrega concluída. 7.1 continua parcial.
