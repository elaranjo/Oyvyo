# Próximo requisito da reconciliação

Incremento de 1.2/5.3. Complementa `assessment-correlation-contract.md`; não conclui essas tarefas.

## Contrato ativo

`agent.goal-reconciliation.v1` é obrigatória na negociação da automação antes de start/resume. O cliente envia `reconciliation_version: 1` e `next_requirement` no pedido de avaliação de entrega existente, preservando protocolo v2. A API antiga sem a capacidade continua disponível para clientes de protocolo; não é fallback do runtime browser. Rust recusa versões explícitas desconhecidas.

O modelo fornece `next_requirement` como null ou objeto exato:

- `kind`: action ou observation;
- `missing_delivery`: qual entrega solicitada ainda falta;
- `next_step`: ação fundamentada ou evidência a investigar.

Cada texto tem no máximo 400 caracteres Unicode, deve ter conteúdo e não pode conter NUL. Campos extras, comandos e permissões são recusados pelo contrato. `pending` exige o objeto; `complete` exige null; `uncertain` admite null ou somente observation. Tipo/parsing TS e desserialização/validação Rust aplicam os mesmos limites. Validade de schema não comprova que a sugestão é semanticamente correta.

O runtime exige o campo na resposta do modelo e encaminha o requisito tipado. O cliente valida antes do transporte. Rust só registra depois de conferir tarefa, revisão, geração, fingerprint e evidências; uma avaliação obsoleta não altera o registro aceito. O registro em memória conserva revisão, geração e fingerprint da avaliação de origem. Conclusão limpa o requisito; troca explícita de objetivo também o remove.

O próximo planejamento recebe a reconciliação anterior nos dados de recuperação, delimitados como evidência não confiável. O objetivo autorizado continua separado. A sugestão não despacha ação, não altera permissão e não avança entrega. Observações posteriores não tornam a avaliação anterior atual: sua geração é preservada e o planejador precisa reavaliar a página corrente. Nenhuma aprovação é armazenada no requisito.

## Evidência e limites

Testes TS cobrem ausência/extras/autoridade/tamanho/Unicode/status incompatível, versão/campo no transporte, capacidade ausente e continuidade do fluxo após preenchimento sem entrega. O serviço Rust cobre registro de pending/uncertain, proveniência no contexto, nenhuma ação/aprovação criada, avaliação antiga rejeitada sem alterar contexto e descarte na mudança do objetivo. Round-trip Rust e rejeição de campo de autoridade são exercitados no tipo.

O smoke integrado usa o sidecar release atualizado e Electron/CDP/Qwen/ShowUI reais; planner e avaliador externos são fixtures declaradas. Não é avaliação independente da qualidade das sugestões de um provider real, nem prova de todos os cenários pending em browser.

O contexto do planejador ainda tem limites e recortes existentes, inclusive nas notas de recuperação. A seleção contextual/consulta adicional e o truncamento explícito continuam em 3.2; este incremento não declara que todo requisito grande chega integralmente ao modelo. Ledger genérico de requisitos, deduplicação material, recuperação comum, investigação sob incerteza, resposta/síntese, journal e retomada durável continuam nas tarefas correspondentes. O registro desta etapa vive na sessão; não é checkpoint operacional. 1.2 e 5.3 permanecem abertas até o escopo integral ser comprovado.
