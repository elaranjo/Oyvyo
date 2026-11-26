# Fechamento da tarefa 7.3 — journal operacional

## Critério e evidência do candidato atual

| Critério de 7.3 | Implementação e prova |
| --- | --- |
| Journal versionado por perfil | CheckpointJournal/NativeJournal validam perfil e tipo de registro. Schema de banco v2, registro operacional e envelope nativo v1 fechados. Preparação não cria banco; commit CAS/refaz fonte/minimiza/confere checksum e readback. Probes checkpoint_write e live_checkpoint_minimizer usam SDK/Rust/SQLite e Python independente. |
| Estágio de despacho e revisão | Projeção retém IDs/revisão/sequência, estágio e expectativa correlacionada; reserva durável antecede execução. verify_durable_dispatch exige DispatchReserved em disco antes de permitir despacho, retry exato e ausência de promoção após falha. Reservar não representa operação executada nem novo consentimento. |
| Ledger e orçamento | Projeção nativa retém histórico sanitizado, contadores e resultados; core guarda ambos os orçamentos. verify_durable_planning_budget e verify_planning_progress mantêm HTTP em voo, leem disco antes da resposta, matam o sidecar com SIGKILL e reabrem os mesmos contadores/falhas/sinais. Falha de persistência impede nova inferência. |
| Migração, backup e rollback | Os testes Rust atuais migration_binds_record_kind_with_verified_backup_and_is_idempotent, failed_migration_rolls_back_version_and_schema_retaining_the_recovery_copy e invalid_migration_backup_is_preserved_and_never_overwrites_the_v1_source conferem v1→v2, cópia íntegra/sincronizada, reabertura idempotente e rollback sem sobrescrever fonte. Schema futuro/legado desconhecido é recusado. |
| Escrita interrompida e corrupção | Teste subprocesso sai sem destructors antes/depois de COMMIT: mantém a revisão durável, reserva e orçamento, sem replay. CAS/rollback, checksum/cópias corrompidas e reabertura são exercitados por SQLite real. Cópia anterior é história, não autorização para ampliar orçamento ou reescrever resultado incerto. |
| Retenção e exclusão | verify_operational_retention confere limite32 e pressão de terminais, restart e recusa de expulsar suspensos. verify_operational_release confere tombstone, handles aposentados, escopo exato, outros perfis intactos, restart e nenhuma recriação de diretório. Core testa corrupção/terminal protegido/rollback de retenção e exclusão. O coordenador do host continua dono de remover o diretório após drenagem. |
| Sem segredos/conteúdo bruto no registro | Projeção remove alvos executáveis, comandos/valores/aprovações, bytes de imagem, observação de página e bases brutas de evidência. Textos passam pelo registro privado vivo do host antes do commit. Testes core/projeção/SDK e probes de minimização inspecionam payload/bytes, valores conhecidos/referências/encoded e revogação entre prepare/commit. Perda de informação fica explícita, sem preencher dado inventado. |
| Hooks instalados e falha bloqueante | automaticOperationalCapture envolve as transições reais e mantém a falha até impedir novos avanços. Smoke atual usa runtime fonte/BrowserManager/ActionAgent/CDP/Rust/SQLite reais e injeta falha/CAS por Python em seis fronteiras: admissão, reconciliação inicial, reserva, operação, efeito e conclusão após ação. Zero ações nas três primeiras; exatamente uma nas demais; nenhum replay/sucesso indevido; Suspended, com snapshot durável quando já existia journal. |

A migração v1→v2 citada é a do journal não tipado do core. NativeJournal estreou com tipo explícito no schema de banco v2 e recusa reinterpretar esse v1 como envelope nativo; core_and_native_envelopes_cannot_be_mixed_in_the_same_journal comprova separação dos tipos atuais. Não há alegação de migração de um formato nativo anterior inexistente ou de compatibilidade futura.

Os491 testes padrão Rust atuais passaram; oito diagnósticos explícitos de modelos permanecem ignorados. Os sete probes e o smoke de seis fronteiras foram reexecutados neste candidato. Frozen-before-run contém fontes/compilados/binário/scripts; o smoke corrigido tem freeze próprio, preservando o original e sua falha.

## Correção da prova de falha

O caso antigo goal passou a atingir a reconciliação inicial introduzida posteriormente. Seu oráculo de uma ação falhou corretamente com zero ações. O harness agora distingue initial-goal de goal após agent_action_result e registra operationReportedBeforeFailure. Não houve relaxamento do produto ou da obrigação de zero/uma ação; a prova passou a cobrir ambas as fronteiras. O script e log originais foram mantidos.

## Decisão e limites

7.3 está concluída para o journal e seus hooks acima. Não é fechamento da recuperação integral7.4, reentrada de dados7.5, UI8.3, todos os estados de ajuda, E2E9.3, qualidade real9.4/9.5, recursos4.7, privacidade2.6 ou distribuição/desempenho. As duas origens compartilhadas com7.4/8.3 permanecem parciais; nenhuma origem é promovida por transferência.

Os probes usam planejadores/avaliadores/consentimento/guarda física de fixture; SIGKILL durante inferência e SQLite são reais, mas não representam crash de toda a aplicação nem teste instalado nos três sistemas. O smoke de falhas executa browser e runtime reais, com proprietário lógico e modelos de fixture, sem main/chat/UI completos. Os testes de migração são locais, não prova de rollout de uma base distribuída. Apagar registros/revogar handles não afirma erasure forense de mídia, WAL ou backups externos.

O minimizador trata dados conhecidos e formatos reconhecíveis; não é detector universal de segredos. A tarefa7.5 ainda precisa solicitar novamente informação indispensável retirada e provar seu fluxo completo. Um needs_user_input não é autorização para retomar: o gate continua fechado. Falha de escrita emergencial pode conservar suspensão somente em memória, sem alegar durabilidade. Não se reduz escopo desses gates para fechar o journal.

Estado:24/55 tarefas concluídas,31 abertas;124 cenários e63 origens preservados;13 implementadas/37 parciais/13 sem prova;not-attested. Mesmos modelos, critérios, flags e orçamentos. Sem conta, download, commit ou publicação.
