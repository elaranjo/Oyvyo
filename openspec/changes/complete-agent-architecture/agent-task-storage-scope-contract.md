# Armazenamento explícito na admissão da tarefa — 7.3–7.5 parciais

## Contrato instalado

`agent_start` aceita `storage_scope` normal ou privado, fechado e validado contra o perfil. A capacidade `agent.task-storage.v1` anuncia esse contrato, sem nova operação. A resposta devolve exatamente o modo solicitado; ausência continua ausência. SDK confere a correlação antes de promover ACK, eventos e metadados, copia o argumento antes de awaits e recusa modo não negociado.

O chat resolve o modo da partição do ProfileContext confiável: normal somente para `persist:profile-<id>`; privado somente para `private:<sessionId>` válido. Nome/ID sugestivo não determina privacidade. Runtime copia o modo antes de awaits, confere perfil e recusa execução privada sem a capacidade, antes de classificação/planejamento/ação. A posição do argumento é preservada mesmo sem janela nativa. Normal com sidecar anterior mantém o protocolo anterior; privado não faz downgrade.

Rust fixa o modo na criação e recusa troca normal/privado, partição ou remoção do modo em um start repetido. Destino do checkpoint deve concordar com a tarefa. Bindings são admitidos sem abrir journal e liberados quando a tarefa terminal é removida da tabela. Isso não constitui política completa de retenção ou encerramento de sessão.

Somente tarefa explicitamente normal abre memória L2 persistente. O caminho vem do SessionStorage instalado, evitando uma segunda resolução independente de variável de ambiente. Privado e modo omitido conservam SQLite em memória do core: não leem episódios normais nem gravam checkpoints/experiências no banco normal. Falha de abertura da memória normal mantém a degradação existente para memória volátil. O banco global de sessão do browser pode existir no bootstrap; não alegar ausência de todo arquivo durante sessão privada.

A projeção NativeHistory preserva o modo validado. Payload histórico sem modo permanece legível e resulta em tarefa em memória. Reconstituição continua uma API de componente suspenso, sem admissão de restauração no produto nem autoridade de execução.

## Prova e limites

Testes Rust injetam banco normal real em arquivo: gravam checkpoint/experiência normal, demonstram leitura por outra tarefa normal e ausência de leitura por tarefa privada/sem modo; as escritas dessas últimas não aparecem no banco normal, inclusive após reabertura. Testes também cobrem modo imutável, perfil inválido, checkpoint privado com destino normal recusado e preservação do modo/compatibilidade histórica na projeção.

SDK testa cópia de argumento e respostas sem modo, normal indevido, perfil/partição alterados, campo extra ou modo não solicitado, recusados antes de metadados/eventos. Runtime testa negativa de downgrade antes da classificação e posição/cópia do argumento. Chat testa os dois modos derivados do contexto real do handler. Fixtures de chat/smoke passaram a usar partições canônicas da aplicação.

`verify_agent_task_storage.cjs` usa SDK/binário/SQLite reais e leitor Python independente: privado e omitido não abrem tabelas L2 no banco normal, normal as abre, troca de modo e checkpoint cruzado são recusados, e checkpoint privado permanece em memória. O probe não executa ações do browser nem inferência; escrita/leitura L2 são provadas pelos testes Rust, separadamente.

Ainda faltam hooks automáticos de checkpoint nas fronteiras de despacho/avaliação, minimizador ligado ao registro privado vivo, reserva durável de todas as ações, decisão/listagem/admissão/IPC/UI de recuperação e observação nova. Memória privada por tarefa não prova compartilhamento de experiências entre tarefas de uma sessão. Exclusão de perfil, encerramento privado, drenagem/revogação/retenção e tratamento de dados legados exigem integração própria. Não apagar histórico pessoal para ocultar linhas antigas sem proveniência suficiente.

Manter o fechamento físico padrão desativado. Tarefas 7.3–7.5 continuam abertas, assim como os demais critérios de modelos reais, E2E/crash/lifecycle, distribuição e desempenho. Nenhum checkbox/origem é promovido: 18/55,37 abertas,124 cenários/63 origens,10/40/13; aceite not-attested. Os três artefatos de planejamento pendentes não são aplicados neste incremento.
