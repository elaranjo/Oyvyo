# Diagnóstico de planejamento em duas inferências

Em três processos independentes, o Qwen0.5B gerou primeiro uma ação e depois uma expectativa, cada uma com seu schema fechado. Foram três cenários públicos sintéticos diferentes dos exemplos textuais anteriores, mas da mesma família de desenvolvimento: revelar mensagem, marcar opção e navegar para URL. O host validou o envelope combinado, sem bind ou despacho.

Nenhuma das nove combinações correspondeu à referência. Em cada processo, os dois primeiros predicados dependeram de propriedades sem estado observável e foram recusados. No cenário de navegação, o modelo propôs select e texto extraído dos metadados de cobertura; o envelope foi estruturalmente preparado, mas não correspondia ao objetivo. Foram 18 inferências, sem reparos. Os três processos terminaram normalmente e descarregaram o modelo.

A divisão é um experimento de diagnóstico, não uma alteração do planejador ou aceite holdout. Não prova impossibilidade de outras abordagens, nem qualidade de browser, segurança semântica ou release. A capacidade pública permanece desabilitada; as respostas e schemas completos estão em docs/evidence/complete-agent-architecture/qwen-two-stage-diagnostic/.
