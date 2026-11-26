# Checkpoint operacional e restauração do core — incremento parcial de 7.3–7.5

## Contrato implementado

`crates/oyvyo-core/src/operational_checkpoint.rs` fornece uma representação operacional distinta de experiências aprendidas e recibos terminais. Schema v1 fechado: tarefa/perfil, revisão e objetivo/estratégia minimizados, disposição da tarefa, orçamento de ações/planejamento, sequência, estágio de despacho, identidade/expectativa pendentes, contadores de recuperação e até32 tentativas com proveniência e resultados. Não contém comando executável, alvo, regra/aprovação, URL ativa, documento, formulário ou imagem.

O chamador ainda deve minimizar TODO texto com o registro de valores privados antes de construir o checkpoint. A validação estrutural, os limites e a rejeição de referências private-input não são detector universal de segredos. `needs_user_input` preserva a perda de informação: o core reconstruído não aceita continuar enquanto o registro recuperado indicar informação indispensável removida.

Journal normal SQLite em caminho explicitamente fornecido pelo host, arquivo0600 em Unix, sem criar diretório ou seguir symlink. Cada arquivo pertence a um perfil; construtor privado abre somente SQLite em memória, sem caminho/WAL/backup em disco. Transação FULL, compare-and-swap por revisão, payload/checksum e uma cópia anterior válida. Até32 tarefas, até128KiB por registro; journal cheio recusa novos registros em vez de expulsar trabalho pendente. Descarte exige tarefa/revisão explícitos e remove a cópia anterior; exclusão de perfil remove registros e mantém tombstone que revoga outros handles antes da remoção do diretório pelo host.

Schema vazio v0 é inicializado transacionalmente. Banco legado desconhecido e versões futuras são recusados sem sobrescrever conteúdo. Migração de um schema operacional anterior efetivamente distribuído ainda não existe, pois esta é a primeira representação; a futura integração não pode confundir journal terminal v2 ou checklist antiga com um checkpoint operacional v1.

Uma cópia anterior íntegra pode ser carregada como histórico quando o registro corrente falha. Ela NÃO comprova contadores/efeitos da gravação perdida. Por isso `recovered_previous` impede reconstrução do core e sobrescrita do checkpoint: não concede orçamento ao voltar a uma cópia antiga. Resultado desconhecido continua exigindo reconciliação; backup não autoriza replay. Contadores acumulados/revisão/sequência não podem retroceder em gravações válidas; checkpoint terminal é imutável.

`AgentRuntimeCore::recover_checkpoint` reconstrói o core suspenso, com a mesma identidade/contagem/limite de ações e sem página, alvos, comando anterior ou fila. O gate bloqueia tanto comandos com alvo quanto navegação sem alvo, e bloqueia Planning/Executing antes de decisão explícita e observação nova. `process_dom_nodes` comum não libera o gate. Após a observação de recuperação o core permanece suspenso; o sidecar ainda precisa conferir orçamento de planejamento e reconciliar o resultado desconhecido antes de permitir Planning. Cancelamento impede aceite posterior.

## Prova e limites

Testes de componente usam SQLite real, reabertura por outro handle, saída de processo sem destructors antes/depois de COMMIT, interrupção transacional, checksum/cópia corrompidos, CAS, limite, perfil, tombstone, privado, schema futuro/legado, campos proibidos, redação e restauração bloqueada. No caso de processo morto após COMMIT, o checkpoint persiste DispatchReserved e o core não repete a ação. Isto prova o componente e sua barreira; não prova as transições reais do AgentService.

O contador de ações confere o teto antes de incrementar: restauração no limite u32::MAX não causa overflow nem concede orçamento novo. O teste também confere que uma tentativa além do teto ordinário não altera o contador persistível.

Correção adicional de lint: comparação do inventário terminal usa `std::slice::from_ref` em vez de clonar a identidade da aba; mesmo predicado/semântica, exercitado pela suíte existente.

## Integração ainda obrigatória

O AgentService ainda não produz/grava este checkpoint e não foi adicionada operação de listagem/retomada ao protocolo. Faltam projeção sanitizada com fontes confiáveis do host, seleção normal/privada explícita, gravações antes/depois das fronteiras reais (incluindo todos os dispatches), reconstrução de AgentTask com ledger/contadores/expectativa, novo escopo observado/autorizado, decisão/IPC/UI, lifecycle/exclusão/drenagem, migração/rollback aplicáveis e provas E2E de crash. A API do core não é uma nova autoridade que substitui Rust/AgentService.

A barreira do core não valida proveniência de uma observação: o sidecar deve fazer isso antes de chamar a API. O orçamento de planejamento pertence ao AgentTask e é armazenado pelo schema, mas ainda não foi reconstruído numa tarefa real. O tombstone da base protege handles abertos; a remoção física e os dados residuais SQLite dependem da integração de lifecycle do perfil. Não há alegação de sanitização integral, assinatura, inferência real ou pacote instalado.

Manter `terminalWindowCloseEnabled:false` no main. Preservados55 IDs/checkmarks,18/55 concluídas,37 abertas,124 cenários/63 origens,10 implementadas/40 parciais/13 sem prova e aceite `not-attested`. Nenhuma tarefa foi concluída por este incremento. O diff de revisão de proposal/design/tasks continua separado e não foi aplicado.
