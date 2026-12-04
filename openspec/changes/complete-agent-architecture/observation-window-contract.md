# Aquisição coerente de conteúdo e alvos — incremento de 3.1

## Janela e invalidação

O caminho ativo de runBrowserTask exige agent.observation-window.v2, que preserva o contrato de evidência de `content.window` e negocia até cinco tentativas de aquisição. acquireAgentObservation cerca a coleta de alvos com uma leitura inicial de conteúdo/campos e uma leitura final que inclui estrutura DOM/AX. Antes de cada tentativa, invalida sincronamente o cache de alvos. Exige documento, grafo acessível de documentos/raízes, contador de mutações e assinatura material iguais nos dois extremos. Somente os alvos da tentativa consistente podem integrar a observação enviada ao Rust.

A identidade privada de documento usa nonce de 128 bits no AgentWorld. Um WeakMap associa nonces e MutationObservers ao documento raiz, shadow roots abertos e documentos filhos acessíveis. Troca de uma raiz altera o hash do grafo; mutações observáveis nesses contextos incrementam o contador comum. Campos/propriedades e conteúdo capturado continuam comparados. Contador não é progresso, confirmação de efeito ou atribuição de atividade humana. Nonces não são IDs de execução ou permissões.

São no máximo cinco tentativas em um orçamento total de 15 segundos, cada leitura limitada a dois segundos, com espera exponencial e jitter limitada a dois segundos e checagem de cancelamento/escopo a cada 50 ms. Mudança durante aquisição descarta os alvos e tenta novamente sem solicitar inferência, executar comando, reiniciar objetivo ou devolver orçamento. Se uma tentativa não produz observação coerente, o agente mostra o retry de leitura sem repetir ação. Ao esgotar o orçamento sem leitura válida, suspende e preserva a tarefa como não verificada; erros de cancelamento, permissão ou privacidade não entram em retry. Se a última tentativa tem uma leitura final válida, mas alvos inconsistentes, exporta somente a página com `targets_unavailable` e zero alvos. Falha de transporte sem leitura final válida não exporta a leitura inicial como atual.

Cancelamento, mudança de perfil/aba/revisão ou intervenção invalidam a aquisição. A epoch privada da percepção impede uma resposta CDP tardia de repopular seu cache. Isso cerca o uso do retorno; não prova interrupção imediata do transporte ou liberação de todos os buffers nativos.

O runtime distingue a falha de leitura da falha da ação: uma observação indisponível não é evidência de que a operação anterior falhou. O esgotamento das tentativas produz suspensão `resource_unavailable`, preserva o checkpoint e informa que a conclusão não pôde ser confirmada. A retomada começa por uma observação nova; não reenvia automaticamente a ação anterior.

## Contrato fechado e sem autoridade adicional

content.window contém schema_version=1, document_id, document_graph_sha256, capture_epoch, status, reason nullable obrigatório, attempts e target_count. A capacidade `agent.observation-window.v2` anuncia que o host pode enviar até cinco tentativas; o sidecar valida esse limite antes de aceitar a evidência. Node/Rust rejeitam campos desconhecidos, formatos/limites inválidos, motivo incompatível e contagem divergente dos nós efetivamente transmitidos. Estrutura disponível deve compartilhar a epoch. targets_unavailable exige motivo conhecido e contagem zero; não significa que a página não contém controles ou que o usuário precisa intervir.

O serviço rejeita payload inválido antes de alterar a tarefa. Uma observação válida sem alvos substitui os alvos anteriores; não mantém IDs antigos para preencher a ausência. O planner recebe a limitação explicitamente. A assinatura material inclui identidade do documento/grafo, mas exclui contador e referências efêmeras de estrutura; nova seleção textual não fabrica alteração humana. Negociação não autoriza execução: proposta Rust, política de dados, consentimento e actionability imediatamente antes de despacho continuam obrigatórios.

A percepção confere o hit-test no shadow root, seus hosts e em cada documento/frame ancestral. Um controle coberto não é admitido porque o documento principal retorna seu host/iframe. Frames com transformação não suportada são recusados. Não há fallback para clicar coordenadas quando essa checagem falha.

## Limites e aceitação

Não é snapshot atômico universal: canvas, shadow fechado, frame inacessível, animação/composição e mudanças após o último extremo conservam suas limitações. Uma checagem de despacho nova continua necessária. Texto além do limite, virtualização, lookup por região/tabela e contexto longo pertencem aos critérios ainda abertos. Custo transitório de observação/AX, memória agregada e cancelamento de todos os RPCs ainda precisam de medição.

As provas incluem helper/SDK/runtime, contrato/serviço Rust e fixture Chromium de mutação em shadow/frame, cobertura e nova aquisição no caminho ativo com release explícito. Planner/avaliador externos do smoke são sintéticos; não representam qualidade de provider real, fluxo integral de chat ou candidato instalado/assinado. 3.1 permanece aberta até comprovar sua matriz integral; nenhum checkbox amplo é fechado por este incremento.
