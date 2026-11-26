# Correlação explícita das operações de tarefa

Incremento de 1.2 que complementa `task-acknowledgement-contract.md` e fecha a ausência de identidade explícita nos retornos operacionais atuais. Não atesta a conclusão integral de 1.2 ou do desenho.

## Negociação e formato

O sidecar anuncia `agent.operation-ack.v1`. O runtime browser exige essa capacidade antes de iniciar ou retomar a automação. O cliente envia `include_task_acknowledgement: true` no envelope de cada pedido de tarefa quando a capacidade está presente. Rust mantém o campo opcional com padrão false, preservando o envelope anterior para pedidos sem opt-in; clientes de protocolo novos também podem falar com um servidor anterior sem a extensão. Essa compatibilidade da API não habilita automação atual num binário sem a capacidade.

O ACK bem-sucedido contém `task_acknowledgement` com nove campos exatos: operation, task_id, profile_id, tab_id, objective_revision, observation_generation, observation_fingerprint, action_id e action_generation. A operação é um enum das operações de tarefa (dezesseis no incremento original; dezessete após agent_reconcile_planning_request). Fingerprint é null apenas quando não há observação (geração zero); ação/geração da ação são nulas juntas quando não aplicáveis. Não há conteúdo de página, valor de formulário, consentimento ou comando nesse envelope.

Rust constrói o contexto depois do tratamento do pedido, a partir da tarefa efetiva no serviço. A referência da ação vem do pedido que o serviço validou, ou da ação efetivamente escolhida no retorno de next_action. Assim, resultado, autorização e descarte continuam identificados mesmo quando a ação pendente já foi consumida. Uma operação rejeitada ou consulta de tarefa inexistente não recebe um ACK de sucesso. O tipo recusa campos extras e operações desconhecidas.

## Conferência no host

O cliente conserva somente a identidade e a observação aceitas na sessão. Confere o contexto com operação/pedido, escopo explícito, revisão solicitada, ação/geração e estado já aceito; resposta antiga não restaura revisão ou geração anterior. Observe aceita exatamente sua geração/fingerprint; mudança de objetivo incrementa a revisão uma vez e invalida a observação; resume confere escopo explícito e os números devolvidos na resposta.

Início e retomada estabelecem a propriedade de uma tarefa no cliente. Consultar uma tarefa desconhecida é somente leitura e não autoriza comandos subsequentes. Reinicialização e invalidação do canal limpam o contexto do cliente; não são reconstrução durável. Reutilizar task_id no Rust com outro objetivo também passa a ser rejeitado: mudar objetivo ou retomar precisa ser explícito.

Correlação inválida é recusada antes de aceitar o contexto ou aplicar eventos anexos. Eventos de tarefa precisam concordar com perfil/aba/revisão/geração reconhecidos no ACK. Validação do lote ocorre antes de atualizar a sessão. Os guardas anteriores de estado/payload, autorização e efeito permanecem necessários: um contexto correto não transforma resultado operacional em efeito confirmado, entrega ou consentimento.

## Prova e limite

A matriz do cliente altera os dez retornos operacionais principais por operação, revisão, geração, fingerprint, ação, geração da ação, perfil, aba, ausência e campo extra. Testes adicionais exercitam sequência positiva, opt-in negociado, bloqueio de tarefa sem escopo, consulta somente leitura, evento de outro escopo, ACK de revisão anterior recebido depois de update e continuidade com a revisão correta. O verificador puro cobre também observações fora de ordem, invalidação por objetivo e retomada com escopo explícito. O runtime recusa a capacidade ausente antes de startTask/despacho.

Rust prova round-trip do tipo, rejeição de autoridade/operação desconhecida, contexto real de início/observação/autorização/resultado e preservação de identidade depois de consumir a ação; avaliação/pedido obsoleto não recebe confirmação de sucesso. O smoke integrado usa o binário release atualizado com Electron/CDP/Qwen/ShowUI reais e planner/avaliador externos de fixture declarada.

1.2 continua aberta para consolidar o contrato completo de recuperação e os demais dados de execução/expectativa, com seu inventário de campos e testes correspondentes. Este ACK correlaciona as operações que já existem; não implementa ledger genérico, journal, ferramentas novas ou a política de recuperação prevista nas outras tarefas. Também não prova correção de julgamento de provider real ou aceite de runtime instalado.

A extensão de reconciliação de planejamento está em undelivered-planning-contract.md: seu ACK é de tarefa/observação, sem ação autorizada; a identidade da proposta não entregue vem no recibo de reconciliação e não permite executá-la.
