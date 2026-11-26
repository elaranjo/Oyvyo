# SDK de restauração por referências — 7.4/7.5 parcial

O SDK agora aceita a extensão opcional reentry.objective nas duas entradas de admissão: tentativa com nonce e entrada direta. A capability agent.recovery-input-reference.v1 é negociada pelo sidecar; sem ela, a extensão é recusada antes do transporte. A UI e runBrowserTask continuam sem ativar reentrada neste incremento.

O SDK compara a instrução restaurada ao objetivo exato do catálogo: apenas referências opacas válidas podem ocupar todos os slots literais [redacted]. Não aceita valor bruto, alteração de objetivo, slot ausente/excedente, campo adicional, referência expirada/malformada, NUL ou excesso UTF-8. É necessário needs_user_input na origem. O input é copiado para a tentativa antes de I/O, sem herdar mutações posteriores do chamador.

O parser fechado da admissão inclui reentry somente quando presente e válida. O recibo preserva source.expected_missing_input=true e precisa declarar a disponibilidade viva correspondente; retirar/substituir a restauração no source ou mudar escopo/orçamento não passa na validação. A seleção de retirada também compara a restauração exata. A entrada antiga sem reentry preserva seu contrato e não pode baixar needs_user_input sem a extensão explícita. A validação de formato sozinha não prova que um valor existe no registro privado; a comparação com o catálogo ocorre nas APIs públicas e é refeita pela autoridade Rust.

## Provas

24 novos testes TS cobrem comparação exata, dados malformados, recibos adulterados, negociação antes do transporte, distinção entre origens de retirada e cópia antes de admissão assíncrona. A suíte focada inclui regressões de catálogo/SDK.

verify_recovery_input_sdk.cjs usa SDK e Rust reais, checkpoint/reinício e leitura SQL independente. Confere mudança de objetivo recusada antes da gravação; cancelamento antes de claim com retirada not_admitted; admissão Suspended sem orçamento novo; observação fresca/contexto; avaliação pending e commit/readback até Planning; journal/backup sem referências e com dependência persistida; retirada exata finalized sem nova gravação; restart exigindo input de novo. Avaliador e minimizador são fixtures declaradas, sem raw value, modelo, browser ou UI. Não é aceite semântico nem evidência de um segredo realmente reinserido em um controle.

O sidecar só muda o anúncio da capability neste incremento; a implementação Rust da restauração é a do candidato anterior, revalidada pelos testes sidecar e protocolo. Não renovar automaticamente provas de pacote instalado ou qualidade real pelo hash novo do binário.

## Trabalho restante

Integrar AgentPrivateInputs vivo e sua existência/escopo/revogação à preparação do pedido; ligar host, runtime, IPC/preload e formulário com decisão explícita, limpeza de campos e cancelamento/profile/lifecycle. runBrowserTask continua recusando catálogo com dados ausentes até receber esse contrato completo: não limpar o flag nem liberar o botão só porque a capability existe. Histórico/efeito incerto, observação e consentimento atuais permanecem obrigatórios. Informação fora dos slots do objetivo e mudança do objetivo precisam de tratamento próprio.

24/55 concluídas,31 abertas;124 cenários/63 origens;13 implementadas/37 parciais/13 sem prova;not-attested. Modelos, flags de produto, orçamentos, specs e checkmarks preservados. Sem conta, download, commit ou publicação.
