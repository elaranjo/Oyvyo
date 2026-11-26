# Interrupções do sidecar durante uma ação

Três processos independentes executaram seis pontos congelados: proposta, reserva de despacho, efeito físico antes do relato, operação relatada, efeito avaliado e avaliação do objetivo. Os 18 casos passaram os critérios do runner. Nos primeiros dois pontos não houve clique físico nem replay na recuperação; nos demais houve um clique antes da interrupção e nenhum clique de recuperação. O estado foi reobservado, o identificador da tarefa foi preservado e o objetivo foi reavaliado na página atual.

O sidecar recebeu SIGKILL; o Chromium permaneceu vivo. Seleção explícita da recuperação, autorização e receptor de entrega são fixtures. As avaliações após retomada passaram pelo modelo autorizado via Ollama, e o gate só foi habilitado em candidato temporário. O runner não testa o chat/renderer nem o encerramento completo do aplicativo; nos pontos anteriores ao clique, sua aprovação significa ausência de replay, não conclusão da entrega. Não se atesta a tarefa 12.3, recuperação de efeitos externos não idempotentes ou release.

O runner foi atualizado antes da série para congelar os pontos solicitados e incluir o hash do módulo de revisão de conclusão, além dos demais hashes. Os três ensaios específicos `external-crash-code1` a `3` repetiram o ponto físico antes do relato, também sem replay. Os registros anteriores permanecem preservados.
