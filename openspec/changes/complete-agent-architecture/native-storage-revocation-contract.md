# Revogação operacional no teardown — 7.3–7.5 parciais

## Contrato administrativo e ordem do host

`operational_storage_release` recebe somente um `StorageScope` fechado e exige capacidade `profile.operational-release.v1` no SDK. Não é ferramenta de modelo, endpoint de renderer ou operação de tarefa/ACK. A resposta correlaciona versão1 e o escopo exato; campos/família/escopo incompatíveis, eventos, ACK ou recovery_context anexados são recusados antes de afetar caches/eventos.

O main aguarda a liberação do journal terminal privado antes de solicitar a liberação operacional da partição; só depois descarta inbox/continuação e permite ao coordenador limpar/liberar a sessão Electron. Na exclusão normal, o hook aposenta o journal terminal e aguarda a revogação operacional antes de o coordenador fechar seus handles/remover o diretório. Ausência do serviço/capacidade, timeout ou erro vetam o teardown e preservam sua pendência. Timeout não comprova cancelamento de I/O; a revogação é monotônica e a nova tentativa de cleanup é idempotente.

## Autoridade nativa

A fila serial do sidecar processa a liberação depois dos pedidos anteriores. A operação revoga o escopo antes de limpar: marca flags, retira tarefas afetadas e seus cores/L2, remove cancelamentos/bindings/journals e recusa admissão ou checkpoint tardio. Liberação privada afeta apenas perfil/partição exatos, incluindo vínculo de checkpoint explícito de tarefa legada; modo ausente não é inferido de nomes. Liberação normal afeta todas as tarefas do perfil, normais/privadas/legadas. IDs de tarefas vivas retiradas não podem ser recriados no processo com outro modo. Tombstones de escopo e IDs têm limites4096 independentes e não são expulsos para abrir capacidade; atingir limite falha sem confirmar liberação.

O journal normal existente recebe tombstone persistente e tem suas linhas/cópias anteriores removidas numa transação IMMEDIATE. Handles independentes também perdem acesso. A API administrativa não cria arquivo/diretório nem migra versão desconhecida; suporta retry após reinício de uma exclusão já confirmada. Sem diretório/journal, não o recria.

SessionStorage migra3→4 para `retired_agent_profiles`. Uma transação grava a revogação e remove linhas do perfil exato em session_snapshots/recently_closed/browsing_history/session_checkpoints/verified_agent_experiences, quando existentes. Novas admissões consultam a revogação persistente mesmo com modo omitido. Triggers bloqueiam INSERT/UPDATE por handles já abertos, inclusive L2; consultas L2 excluem perfil aposentado. Outros perfis e registros legados sem atribuição comprovada não são apagados por suposição. Cópias/importações legadas ambíguas continuam exigindo seu tratamento específico.

O SDK aposenta metadados de tarefa/armazenamento/recuperação/continuação/evidência ligados ao escopo somente após resposta válida, e limpa vínculos ao reiniciar. Isso não resolve todos os limites gerais de caches de4.7.

## Provas e limites

Testes Rust cobrem handles independentes, migração, rollback da exclusão, checkpoints e experiências L2, persistência após reopen, partições distintas, tarefas normais/privadas/legadas, ID tardio, idempotência e capacidade de tombstones. Nove testes SDK verificam capacidade, limpeza exata de metadados e rejeição antes de eventos/metadados. `verify_operational_release.cjs` usa SDK/Rust/SQLite reais e leitor Python independente; as linhas L2 adicionais são fixture SQL declarada. Prova journal tombstonado, sobrevivência do outro perfil/legado, restart e nenhuma recriação de diretório.

`smoke_operational_storage_main.cjs` inicia o main/preload/React reais do checkout macOS, cria/exclui perfil por IPC e confirma remoção do diretório somente após o hook nativo. Um processo de seed separado fornece journal histórico e dados de sessão; não representa tarefa ativa do main. Versão99 injetada prova CLEANUP_FAILED/arquivos preservados e retry após restaurar a versão2. Confirma parada do sidecar observado e fechamento manual normal. Não exercita encerramento de janela privada no App, tarefa terminal ativa, modelo, diálogo OS ou pacote instalado.

Restam prova completa de drenagem com tarefas/teardown privado no produto, recuperação admitida/listagem/decisão/IPC/UI/observação nova, orçamento persistente de planejamento em voo, caches/legacy e demais gates. A implantação desses hooks não conclui7.3–7.5 nem habilita fechamento físico padrão. Manter18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested; o diff de planejamento permanece pendente.
