# Transporte tipado positivo em candidato isolado — parcial de 5.1

Três processos independentes passaram pelo SDK TypeScript compilado, JSONL e ator Rust reais em uma cópia temporária. Somente nessa cópia, o gate tipado foi habilitado e o planejamento foi encaminhado diretamente a um provider HTTP loopback de fixture. O provider e as duas observações eram sintéticos; nenhuma ação física ou chamada de modelo foi executada.

Em cada processo, o SDK negociou o marcador tipado, recebeu recibo ligado a tarefa/janela/ação/observação, registrou resultado operacional simulado, submeteu observação posterior e avaliação independente confirmada. Uma segunda avaliação foi recusada. O gate da fonte do produto permanece false.

As primeiras tentativas falharam e foram preservadas: sem roteamento de fixture o agente suspendeu com modelo local indisponível; depois, um nó sem bounding box foi filtrado; uma caixa sem centros causou timeout de parsing. O produtor final fornece uma caixa completa. Os diffs das duas alterações da cópia e os logs são preservados. Essa prova não cobre browser, chat, dados privados, recursos nativos, modelo real, holdout ou release; não habilita a capacidade.
