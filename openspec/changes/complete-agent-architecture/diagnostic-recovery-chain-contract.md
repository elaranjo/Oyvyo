# Trilha completa de recuperação — fechamento de 8.4

## Implementação e autoridade

O runtime liga observação aceita, expectativa opaca, seleção, resultado operacional, avaliação de efeito/impacto e decisão de entrega. A revisão do objetivo é a identidade da instrução autorizada; a expectativa e as evidências recebem referências HMAC com chave efêmera, antes de qualquer callback de diagnóstico. O sink aplica sua própria pseudonimização e conserva igualdade na sessão. Esses IDs não contêm texto nem autorizam execução, seleção, replay ou consentimento; não permitem correlação entre processos.

agent-evidence-accepted só é emitido após ACK da observação. rust-action-selected, rust-task-step e rust-effect-assessed compartilham expectativa; a avaliação referencia evidências antes/depois e gerações. rust-task-completion-assessed referencia a evidência da entrega e o status aceito pelo Rust. Fonte, sequência por tarefa, timestamp, revisão, ação quando existente, geração e códigos fechados de decisão/motivo permitem reconstrução sem consulta, conteúdo de página, orientação ou imagem brutos.

A chegada de orientação após planejamento produz stale-action-discarded somente após ACK do descarte, antes de agent-guidance-applied. A aplicação conserva a revisão quando a instrução mantém o objetivo. Início e parada distinguem pedido/estado observado de estado indisponível; metadados não inventam ACK ou conclusão.

O Rust registra escalate/external_planning_requested ao selecionar inferência externa e reject/repetition_blocked ao recusar uma proposta repetida no mesmo estado antes do despacho. Escalonamento significa solicitação, não sucesso de provider. O SDK valida os pares fechados sob o mesmo escopo negociado. O buffer continua volátil, opt-in, limitado a32 com omissão explícita. Nenhum checkpoint ou formato legacy recebe trace sem solicitação.

## Prova do critério completo

smoke_diagnostic_recovery_chain.cjs usa handleChatInput/main reais, Chromium/CDP, executor físico, SDK, controlador Rust e arquivo sanitizado real. Três processos finais, congelados antes da execução, passam preenchimento → proposta prematura de ajuda → revisão independente/investigação → orientação pelo chat → descarte aceito → orientação aplicada → submissão → efeito confirmado → entrega complete. Há exatamente duas operações físicas por processo (replaceText e clickId), uma submissão, uma autorização e nenhuma espera por ajuda. A revisão continua1. Sequência consecutiva e referências ligam as cinco verificações: objetivo, expectativa, operação, efeito/impacto e entrega pedida.

Cada processo inclui apiToken sensível em input sem type=password e eco em texto fora do formulário. O segredo não aparece nos pedidos ao planejador/revisor/avaliador nem no arquivo de diagnóstico. Consulta, recibo, orientação sentinela e endpoint também ficam fora do diagnóstico. A página impede envio HTTP do formulário. Modelo, revisão semântica, consentimento e orientação são fixtures explícitas; a execução física e os ACKs são reais. Janela oculta/canvas e ausência de screenshot são configuração da fixture, não prova de painel renderizado.

Os testes de runtime conferem correlação e descarte aceito; o SDK aceita escalonamento/repetição com pares corretos e rejeita escopo antigo. O teste Rust de repetição percorre12 combinações de papel/estado material, verificando rejeição antes do despacho e metadado correspondente. O probe de transporte confere três eventos fechados e ausência do trace em consulta comum posterior. As suítes completas e seus números são registrados no selo validation.json após execução, sem antecipar resultado.

O primeiro cenário native-before executou a submissão, mas reprovou a ausência do evento de descarte. native-current é intermediário anterior aos últimos motivos fechados; seus quatro snapshots são preservados. Apenas native-final-1..3 provam o candidato final. O aviso de carga inicial abortada decorre de createTab seguido de loadURL na fixture; a página final e os efeitos físicos são conferidos. O timeout de navegação da submissão sem navegação é registrado e não serve como prova de efeito: a avaliação usa recibo atual.

## Fechamento e limites

8.4 e as duas origens exclusivamente mapeadas a ela estão implementadas quanto ao comportamento diagnóstico. A matriz permanece124cenários/63origens, not-attested: este fechamento não aprova9.4/9.5, painel renderizado, provider cloud, release instalado/assinado nem outras fronteiras de2.6. Logs não têm garantia de assinatura, relógio monotônico ou recuperação dos eventos internos omitidos.

Estado após fechamento:27/55tarefas,28abertas;16origens implementadas/34parciais/13sem prova. Somente Qwen0.5B, conforme decisão explícita; comparação1.5B recusada e nenhum modelo baixado. Fechamento físico padrão permanece desabilitado. Evidências anteriores são históricas e não são renovadas por rehash. Sem commit, publicação, conta ou sincronização/arquivamento final de specs.
