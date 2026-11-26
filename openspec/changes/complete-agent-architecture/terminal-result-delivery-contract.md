# Resultados terminais com confirmação de leitura — 7.3–7.5/8.2–8.3 parciais

## Armazenamento e migração

O journal usa envelope v2, acrescentando acknowledgedAtMs em cada registro. Preparação e resultado novos começam não lidos. acknowledge exige ID e digest do resultado reconciliado no próprio perfil/partição; não aceita prepared, resultado diferente nem campos extras. A gravação confirma arquivo/substituição/diretórios pelo mesmo backend transacional. Retry exato preserva timestamp/estado e reconfirma durabilidade. Ler um resultado não altera goal, taskStatus, orçamento, ledger ou autoridade Rust.

Resultados completos não lidos, preparações e objetivos pending/uncertain não são expirados/evictados. Apenas resultados completos explicitamente lidos podem sair por capacidade/retencão; a retenção usa o momento de leitura, preservando também o limite no backup. Ao atingir128 registros protegidos, a preparação falha antes do efeito físico, em vez de perder o evento.

V1 válido é validado por checksum, schema fechado e perfil antes de ser projetado em v2 como não lido. A consulta não regrava arquivo. A primeira mutação guarda os bytes exatos v1 como backup e substitui a primary por v2; interrupção de migração conserva o arquivo legado. Corrupção pode recuperar backup validado como antes; versões futuras não fazem downgrade. Backup anterior à leitura pode reexibir resultado, com ID estável: não se alega entrega exactly-once nem restauração de AgentTask.

Falha de ACK de leitura retorna erro à interface. Uma substituição seguida de fsync com falha pode deixar bytes de ACK legíveis, sem confirmação de durabilidade ao caller; retry exato continua sincronizando. O clique de leitura é a intenção autorizada; não concede execução ou conclusão de tarefa. Um crash/backup pode reapresentar o resultado. Este ACK não é o retry de finalização pós-ação, cujo veto de teardown permanece próprio.

## Inbox normal e privado

TerminalResultInbox usa o journal como fila durável normal. Consulta devolve apenas ID/digest, goal, effect, closed e updatedAtMs, sem tarefa/escopo/objetivo/página/URL/valores. Publicar exige resultado já confirmado e exatamente correlacionado no journal, perfil/partição atuais e AbortSignal vigente após a consulta. A notificação de atualização não transporta dados; o renderer precisa buscar com sua própria autoridade.

No privado, a projeção publicada fica numa Map por perfil/partição, sobrevivendo à limpeza do recibo operacional da tarefa. Não entra no worker, arquivo normal ou sessão privada seguinte. ACK privado só remove a projeção em memória; tombstones de leitura são limitados a256 e a caixa a128 resultados não lidos. Publicação repetida é deduplicada enquanto seu recibo/tombstone está disponível. Overflow recusa o novo evento sem evictar antigos. assertCapacity está disponível para ser ligado à preparação antes do efeito na integração terminal restante.

O main instala a inbox e os canais de consulta/leitura, elimina projeções privadas no encerramento confirmado da partição, na exclusão explícita do perfil e no fim dos recursos. Um publish que terminar depois de revogação não repõe a caixa. O main ainda não passa deliverTerminalResult ao chat: publicação por tarefa e preparação de capacidade privada devem ser ligadas junto à continuação segura e seus gates. Não liberar close-window apenas porque a superfície de leitura existe.

## IPC e interface

Os canais agent-terminal-results-list e agent-terminal-result-acknowledge são profile-scoped. Perfil/partição vêm do sender/frame principal de shell registrado; o payload não escolhe destino. Janela ativa e dono são revalidados depois dos awaits, junto à situação atual do perfil. Página, subframe, frame substituído, janela fechando, perfil trocado e parâmetros extras falham sem refletir erros/páginas/caminhos do storage.

O preload sandboxed expõe métodos específicos, sem ipcRenderer genérico. TerminalResults aparece no ChatPanel; o App fornece a identidade atual do perfil/partição. A resposta precisa coincidir com essa identidade. Troca de contexto oculta dados antigos imediatamente; geração/request ID descartam respostas tardias e cleanup remove listeners. Falhas mostram mensagem fixa e pedem recarga; nenhum segredo ou texto do modelo entra no cartão.

Os cartões distinguem Tarefa concluída, Entrega pendente e Resultado incerto. Marcar como lido é ação explícita, independente da execução; pending continua Suspended. O componente não oferece retomada falsa nem envia comando/modelo. Atualiza ao montar, focar, voltar à visibilidade ou receber evento vazio, usando strings pt-BR/en. A revisão React conferiu dependências primitivas, descarte por geração, limpeza de subscriptions, importações sem Node no bundle e botões/region/alert acessíveis.

## Provas e limites

25 testes do backend incluem migração interrompida/backup exato, leitura correlacionada/idempotente, fsync incerto, proteção de resultados completos não lidos e pending lido ainda protegido.24 testes do writer incluem ACK normal no worker e privado sem disco.9 testes de inbox/IPC cobrem projeção, resultado sem commit, cancelamento, retenção privada após cleanup, capacidade, revogação, callers e perfil adversariais, resposta tardia e erro fixo. O conjunto backend/writer/inbox/preload tem68 testes.

smoke_terminal_result_delivery.cjs renderiza o componente React real no Electron com preload sandboxed e IPC/worker/perfis reais, em shell de fixture com recibos sintéticos. Afirma também window.electronBrowser.createTab para não aceitar UI sem bridge. Confirma leitura normal em outro processo, recarga/nova janela com unread preservado, pending não concluído, negativa entre perfis, privado sem alterar o arquivo normal e nova partição sem registros anteriores. A captura do componente foi inspecionada; não é captura/prova do App completo ou instalado.

Relatórios do candidato em docs/evidence/complete-agent-architecture/terminal-result-delivery/ preservam o audit anterior e screenshot própria. Recibos sintéticos não são evidência de modelo/ação real. Permanecem a ligação finalizador→inbox no main com preflight de capacidade, continuação autorizada em contexto novo sem replay, prova completa de chat/renderer/app.shutdown/quit/OS, journal operacional/migração/restore de AgentTask e isolamento privado integral. Os demais37 critérios, avaliações reais e distribuição não são substituídos por esta UI. Mantidos18/55,124 cenários,63 origens,10/40/13 e aceite not-attested; nenhuma tarefa/origem promovida.
