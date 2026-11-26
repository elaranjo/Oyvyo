# Retenção operacional sob pressão — 7.3 parcial

## Política e integração

O commit de checkpoint do broker usa `save_with_terminal_retention`, com os IDs vinculados ao mesmo escopo como proteção. O journal conserva o limite de 32 registros. Quando uma inserção nova encontra exatamente esse limite, pode retirar um único registro atual válido `Completed`, `Failed` ou `Cancelled`, sem vínculo ativo e diferente do ID inserido. A ordem é lexical por ID, sem promessa de recência. Updates de revisão e retry exato de metadados não acionam retenção. A API `save` anterior continua recusando journal cheio sem remoção implícita.

A seleção, validação, remoção da linha inteira (incluindo a cópia anterior) e inserção ocorrem na mesma transação SQLite `IMMEDIATE`. Uma falha de inserção desfaz também a remoção. A leitura de candidatos limita número e bytes por registro. Snapshot atual corrompido, de versão futura, escopo incompatível, ativo ou suspenso não pode ser removido; cópia anterior válida não torna um registro incerto elegível. Se nenhum candidato for seguro, a escrita falha e o caminho automático já existente suspende sem autorizar nova execução.

A liberação do vínculo pelo prune do AgentService torna um registro terminal elegível. Ler um recibo não o torna elegível nem apaga registros. Recuperação continua exigindo decisão e contexto novos; a retenção não restaura tarefa ou reutiliza autoridade.

## Prova e limites

Testes Rust exercitam três disposições terminais, vínculo protegido, estado suspenso, corrupção/cópia anterior, versão futura, escopo incompatível, falha de INSERT com rollback, reabertura e proteção inválida. O teste do broker passa por prepare/commit/retry normal/privado e verifica que retry não remove outro registro.

`src/scripts/verify_operational_retention.cjs` usa SDK/binário/SQLite reais e leitor Python independente: 32 tarefas nativas canceladas, inserção com retenção, restart do sidecar, ordem lexical, 33 tarefas privadas sem alterar o journal normal e recusa quando todos os registros são suspensos. Essa última variante é uma fixture declarada com injeção SQLite; não comprova recuperação pelo produto. Não há inferência de modelo ou ação no browser nessa prova.

Restam exclusão/revogação de writers/handles por perfil, encerramento privado, retenção de outros stores, drenagem completa, recuperação admitida/UI/observação nova, orçamento de planejamento em voo e demais critérios da change. Esta entrega não fecha 7.3–7.5. Preservar 18/55, 37 abertas, 124 cenários, 63 origens, 10/40/13 e aceite `not-attested`; fechamento físico padrão segue desabilitado. O diff de planejamento permanece pendente e não é aplicado.
