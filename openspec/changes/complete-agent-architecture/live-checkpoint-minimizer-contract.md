# Minimizador operacional vinculado ao registro privado vivo — 7.3–7.5 parciais

## Contrato

`AgentPrivateInputs.checkpointMinimizer` produz o callback síncrono exigido por `writeTaskCheckpoint`. Copia tarefa/perfil/aba na criação e valida o vínculo a cada texto. Não copia uma lista antiga de segredos: valores inseridos depois por orientação, redação herdada da superfície e entradas atuais participam de cada minimização. Referências privadas atuais/expiradas são aposentadas; referências percent-encoded em URLs são decodificadas para aposentadoria. Segredos reconhecíveis pelo sanitizador existente também são retirados.

O resultado contém somente texto sanitizado e `needs_user_input`. Alteração pela sanitização, referência retirada ou marcador de redação prévio conservam a perda de informação explicitamente. O checkpoint não recebe valores substitutos inventados. Texto fora do limite ou contendo NUL é recusado, sem truncar silenciosamente um prefixo.

Revogação, clear, alvo destruído e aba alterada invalidam callbacks antigos. Preparação de transferência, isoladamente, não transfere autoridade. Após transferência validada, o host precisa vincular novo callback ao destino atual; a redação de dados conhecidos permanece. A selagem terminal exata conserva somente a minimização após destruição da view, sem reabrir resolução de entradas ou observação. Revogação explícita também invalida esse caso selado.

O callback não é guarda física, concessão para agir ou prova de durabilidade. O SDK continua exigindo correlação atual da tarefa, sinal e guarda síncrona do host antes/depois de prepare/minimização/commit. Um caller não pode substituir essa guarda pelo fato de possuir o callback. O minimizador trata valores conhecidos e formatos reconhecíveis; não constitui detecção universal de conteúdo sensível.

## Evidência

Dezesseis testes novos exercitam atualização do registro, identidade copiada, três vínculos estrangeiros, revogação/clear/destruição, referências encoded, redação herdada, selagem/revogação terminal, transferência real de aba, padrões de credencial e limites. O arquivo completo tem55 testes.

`verify_live_checkpoint_minimizer.cjs` passa o minimizador do AgentPrivateInputs real ao SDK/binário Rust e lê o SQLite por processo Python independente. Objetivo contém referência opaca e estratégia contém reflexão sintética de dois valores conhecidos, um inserido após criar o callback. URL já redigida e encoded conserva a necessidade de informação; payload persistido não contém os valores/referências, declara perda de informação e tem digest igual ao recibo. Revogar o registro após prepare impede commit, conservando revisão/conteúdo anteriores. O probe usa alvo/guarda física de fixture e não executa browser ou modelo.

## Trabalho restante

Runtime/chat ainda não instalam captura automática. A reserva durável de despacho de ações de página, os checkpoints antes/depois de ações/avaliações, as guardas físicas do produto e falhas de escrita precisam ser integrados juntos. Não ativar parcialmente um fluxo que execute sem a gravação necessária. Este callback é a dependência de minimização dessa integração.

Persistem restauração admitida/decisão/IPC/UI/observação nova, lifecycle normal/privado, drenagem/revogação de writers, retenção/exclusão e dados legados, além de todos os gates de avaliações reais/distribuição/desempenho. Main mantém fechamento físico padrão false.18/55,37 abertas,124 cenários/63 origens,10/40/13; aceite not-attested. Nenhum checkbox/origem promovido; proposta/design/tarefas em revisão permanecem intactos.
