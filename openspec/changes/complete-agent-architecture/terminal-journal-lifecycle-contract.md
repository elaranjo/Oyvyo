# Lifecycle do journal terminal — 7.3–7.5/8.2 parciais

## Instalação e limite de capacidade

O bootstrap cria uma instância compartilhada de `AsyncTerminalTaskJournal` na raiz normal do `ProfileStorageFactory`, após inicializar os perfis. A criação dessa raiz é setup normal; requests privados continuam em memória e não abrem worker ou arquivos. O main fornece a mesma instância ao chat, à exclusão de perfil e ao encerramento privado/shutdown. Não há segunda autoridade de tarefa nem novo caminho de modelos.

O main ainda não fornece `onTerminalWindowReconciled`: instalar o serviço de preparação não libera a descoberta de close-window. O finalizador real, saída terminal segura e continuação com contexto novo conservam seus critérios. Não atribuir à instalação do journal o fechamento de8.2 ou journal operacional completo.

## Exclusão de perfil

O IPC profile-delete-confirmed preserva a resolução do remetente e a validação existentes. O serviço propaga um hook interno ao `ProfileDeletionCoordinator`. Depois de marcar pending-deletion, o coordenador aguarda a revogação/drenagem/exclusão de recibos e revalida estado e ausência de janelas antes de fechar handles e remover o diretório. Pedidos concorrentes do mesmo ID compartilham a operação. Falha não reflete texto livre do writer, retém o diretório do perfil e evita remover os outros stores, permitindo retry; cancelamento de exclusão ou janela aberta durante a espera impede remoção.

retireProfile instala revogação antes de aguardar, tem prazo finito (5s padrão, máximo30s) e não agenda deleteAll se o prazo vencer antes de terminar a drenagem. Se o comando já foi enviado ao worker ao expirar, seu resultado é desconhecido; não há cancelamento de filesystem presumido. O diretório físico não é removido sem confirmação recebida pelo coordenador. Retry explícito é idempotente; uma escrita anterior que recebe ACK depois da revogação não concede sucesso ao caller nem recria o perfil após a exclusão.

## Encerramento privado

O coordenador privado chama o hook após confirmar o fechamento de suas abas e antes de limpar permissões, Chromium storage e registro de sessão. O main fornece a partição originada no próprio coordenador, com prazo30s. releasePrivatePartition impede preparações novas para aquela partição e aguarda a retirada dos recibos pela tarefa dona. Finalização e limpeza exata continuam possíveis durante essa espera, mesmo após falha do writer normal; nenhum recibo privado cruza o worker.

A tarefa conserva seu recibo até a reconciliação/cleanup. Retirar o último registro libera a espera e permite apagar a sessão real. Timeout mantém metadados e reprova o teardown, sem considerar dados apagados ou reabrir a mesma partição. O coordenador compartilha teardowns concorrentes e permite retry explícito após uma falha; a partição segue bloqueada até sucesso. Retry reaproveita o fechamento de abas confirmado, sem repetir efeitos físicos. Nenhum retry automático de ação agêntica é introduzido.

## Shutdown

shutdown mantém a ordem: `ShutdownCoordinator` → drenagem de tarefas/leases existentes → `terminalJournal.runAfterDrain(shutdownResources)`. O gate do journal impede novos pedidos, aguarda o writer dentro de5s e só então inicia teardown de modelos, stores, BrowserManager e sidecar. Timeout veta a callback de teardown; não fecha/cancela o worker nem considera escrita confirmada. Depois de o disco terminar, uma nova tentativa explícita pode drenar e prosseguir. Falha da callback libera a quiescência do journal, permitindo recuperação do host; close ocorre somente no fim dos recursos.

A drenagem de tarefas existentes conserva proteção limitada e rejeita novas tarefas durante shutdown. A instância do journal é fechada depois dos demais recursos. A prova de componentes não equivale a executar a função shutdown do bootstrap nem ao quit de um aplicativo instalado; esses gates permanecem em9/10/11 e na integração terminal restante.

## Prova e restante

51 testes focados (cinco arquivos) incluem17 do serviço assíncrono, exclusão de perfil, IPC de administração, lifecycle privado e coordenador de shutdown. Cobrem espera, recusa de novas preparações, timeout sem teardown tardio, retry após disco/falha, exclusão cancelada/janela concorrente e teardown privado deduplicado sem repetir fechamento de abas.

`smoke_terminal_journal_lifecycle.cjs` usa Electron/Worker compilado, ProfileRegistry/StorageFactory/SettingsService reais e uma partição Chromium real. A exclusão só remove diretório depois do writer; cookie privado permanece até a limpeza dona e então é apagado; drenagem limitada reprova teardown e aceita retry. Recibos, declaração de abas já fechadas e callback de teardown são fixtures. A prova não executa main.bootstrap, shutdownResources real, chat/modelos ou UI renderizada; não há alegação de app.shutdown/quit completo.

Os relatórios do incremento ficam em `docs/evidence/complete-agent-architecture/terminal-journal-lifecycle/`, com audit anterior preservado e candidato próprio. Relatórios históricos de serviço não instalado descrevem seus incrementos, não o estado deste bootstrap.

Restante: finalizador de produção com persistência/resultados/entrega e falha de gravação, continuação sem replay e contexto novo, renderer ausente, app.shutdown/quit/beforeunload OS; journal operacional com objetivo sanitizado/expectativa/ledger/orçamentos/migração/recuperação explícita; isolamento privado integral de core/experiências/canais; todas as demais37 tarefas, avaliações reais e distribuição. Mantidos18/55,124 cenários,63 origens,10/40/13 e aceite not-attested. A revisão de proposal/design/tasks preparada para aprovação permanece separada e não foi aplicada por esta implementação.
