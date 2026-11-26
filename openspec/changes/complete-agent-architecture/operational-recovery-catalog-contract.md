# Catálogo operacional normal por perfil — 7.4 parcial

## Consulta histórica, sem admissão

`profile.operational-recovery-catalog.v1` anuncia `operational_recovery_list`. A entrada contém somente um ID de perfil limitado; paths, partições, comandos e decisões não são aceitos. Essa consulta fica no SDK do host, sem ferramenta de modelo ou endpoint renderer instalado por este incremento. Ela não integra as 23 operações autoritativas de tarefa e não emite ACK de admissão.

O serviço resolve o diretório normal já existente, recusa symlinks/escopo revogado e abre um snapshot SQLite com flags read-only e transação de leitura. Não inicializa arquivo ausente, migra schema, altera permissões, grava payload ou instala tarefa. Schema atual/tipo/perfil são conferidos antes de ler as até32 linhas. O teste de concorrência usa WAL explicitamente como fixture para confirmar que uma escrita concorrente não altera o snapshot; não muda o modo de journal do produto.

Sem arquivo em perfil existente, retorna catálogo vazio sem criar banco. Diretório ausente, scope/tipo/version incompatíveis, corrupção ou recuperação de backup de revisão incerta retornam erro distinto, sem simular ausência de tarefas. Modo histórico de armazenamento não explicitamente normal é recusado para manutenção; não se infere normal/privado pelo nome do perfil.

Cada item contém tarefa, revisão do objetivo, revisão/digest do registro, objetivo já minimizado, informação removida, estágio histórico, disposição active/suspended, orçamento e presença de proprietário vivo. Não inclui comando/alvo, autorização, URL/DOM, imagem ou erro bruto. Registros terminais são excluídos após validação; privado permanece apenas em memória, fora dessa consulta normal. Proprietário vivo significa instância ainda presente na sessão, sem afirmar que ela esteja executando. Digest/revisão são referências para futura revalidação, sem concessão de retomada ou garantia de atualidade após a leitura.

## SDK e provas

O SDK exige capacidade, ID válido e envelope/esquema fechado, perfil exato, até32 IDs únicos, estágios/disposições conhecidos, inteiros seguros, consumo dentro dos budgets, digest e texto limitado sem referências executáveis privadas. Resposta inválida ou indisponibilidade lança erro, sem produzir catálogo vazio ou alterar contexto de tarefa. A cópia retornada não compartilha referências com o payload recebido.

Dois testes core conferem snapshot read-only, recusa de escrita e preservação do snapshot durante escrita em WAL de fixture; arquivo ausente não criado, perfil incorreto recusado e schema futuro mantido. Três testes do broker conferem minimização/propriedade/reabertura, vazio sem arquivo, isolamento privado, exclusão terminal e corrupção não escondida. Quinze testes TypeScript cobrem contrato, limites, comandos inesperados, perfil, referências privadas, capacidade e erros de transporte.

`verify_recovery_catalog.cjs` usa SDK/Rust e SQLite/Python reais. Confere revisão/digest contra o recibo de escrita, objetivo redigido e informação faltante, proprietário antes/depois de restart e registros/revisões inalterados pela consulta. Privado e terminal não aparecem; outro perfil mantém suas entradas. Vazio não cria banco, perfil ausente não é recriado, traversal é recusado também no protocolo nativo, corrupção/schema futuro/modo legado não viram vazio e revogação segue recusada após restart. Não há inferência de modelo, browser, UI renderizada ou restauração pelo produto.

## Continuação para completar 7.4

Integrar decisão explícita e admissão atômica com revalidação da revisão/digest, perfil/aba/janela atuais, exclusão de proprietário concorrente e registros de cancelamento/storage. Exigir observação nova, reconciliação de ação incerta sem replay e autorizações novas. Informação removida deve ser solicitada novamente e minimizada antes de uso/persistência. Conectar listagem/decisão/admissão ao host/IPC/UI e ao runtime; comprovar os cenários de crash, contexto obsoleto, rejeição e isolamento pela entrada do produto.

Permanecem os demais critérios de journal/ledger, lifecycle, modelos reais e distribuição/desempenho. Manter18/55,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Main físico false; proposta/design/checklist originais e rascunhos pendentes de aprovação não são alterados por este incremento.
