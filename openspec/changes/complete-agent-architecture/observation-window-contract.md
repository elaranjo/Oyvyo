# Aquisição coerente de conteúdo e alvos — incremento de 3.1

## Janela e invalidação

O caminho ativo de runBrowserTask exige agent.observation-window.v1. acquireAgentObservation cerca a coleta de alvos com uma leitura inicial de conteúdo/campos e uma leitura final que inclui estrutura DOM/AX. Antes de cada tentativa, invalida sincronamente o cache de alvos. Exige documento, grafo acessível de documentos/raízes, contador de mutações e assinatura material iguais nos dois extremos. Somente os alvos da tentativa consistente podem integrar a observação enviada ao Rust.

A identidade privada de documento usa nonce de 128 bits no AgentWorld. Um WeakMap associa nonces e MutationObservers ao documento raiz, shadow roots abertos e documentos filhos acessíveis. Troca de uma raiz altera o hash do grafo; mutações observáveis nesses contextos incrementam o contador comum. Campos/propriedades e conteúdo capturado continuam comparados. Contador não é progresso, confirmação de efeito ou atribuição de atividade humana. Nonces não são IDs de execução ou permissões.

São no máximo três tentativas, cada uma com prazo de cinco segundos e checagem de cancelamento/escopo a cada 50 ms. Mudança durante aquisição descarta os alvos e tenta novamente sem solicitar inferência, executar comando, reiniciar objetivo ou devolver orçamento. Se a terceira tentativa ainda muda e há leitura final válida, exporta essa evidência com targets_unavailable e zero alvos. Falha de transporte sem leitura final válida não exporta a leitura inicial como atual. O runtime interrompe a aquisição indisponível no escopo estável, evitando um loop externo ilimitado.

Cancelamento, mudança de perfil/aba/revisão ou intervenção invalidam a aquisição. A epoch privada da percepção impede uma resposta CDP tardia de repopular seu cache. Isso cerca o uso do retorno; não prova interrupção imediata do transporte ou liberação de todos os buffers nativos.

## Contrato fechado e sem autoridade adicional

content.window contém schema_version=1, document_id, document_graph_sha256, capture_epoch, status, reason nullable obrigatório, attempts e target_count. Node/Rust rejeitam campos desconhecidos, formatos/limites inválidos, motivo incompatível e contagem divergente dos nós efetivamente transmitidos. Estrutura disponível deve compartilhar a epoch. targets_unavailable exige três tentativas, motivo conhecido e contagem zero; não significa que a página não contém controles ou que o usuário precisa intervir.

O serviço rejeita payload inválido antes de alterar a tarefa. Uma observação válida sem alvos substitui os alvos anteriores; não mantém IDs antigos para preencher a ausência. O planner recebe a limitação explicitamente. A assinatura material inclui identidade do documento/grafo, mas exclui contador e referências efêmeras de estrutura; nova seleção textual não fabrica alteração humana. Negociação não autoriza execução: proposta Rust, política de dados, consentimento e actionability imediatamente antes de despacho continuam obrigatórios.

A percepção confere o hit-test no shadow root, seus hosts e em cada documento/frame ancestral. Um controle coberto não é admitido porque o documento principal retorna seu host/iframe. Frames com transformação não suportada são recusados. Não há fallback para clicar coordenadas quando essa checagem falha.

## Limites e aceitação

Não é snapshot atômico universal: canvas, shadow fechado, frame inacessível, animação/composição e mudanças após o último extremo conservam suas limitações. Uma checagem de despacho nova continua necessária. Texto além do limite, virtualização, lookup por região/tabela e contexto longo pertencem aos critérios ainda abertos. Custo transitório de observação/AX, memória agregada e cancelamento de todos os RPCs ainda precisam de medição.

As provas incluem helper/SDK/runtime, contrato/serviço Rust e fixture Chromium de mutação em shadow/frame, cobertura e nova aquisição no caminho ativo com release explícito. Planner/avaliador externos do smoke são sintéticos; não representam qualidade de provider real, fluxo integral de chat ou candidato instalado/assinado. 3.1 permanece aberta até comprovar sua matriz integral; nenhum checkbox amplo é fechado por este incremento.
