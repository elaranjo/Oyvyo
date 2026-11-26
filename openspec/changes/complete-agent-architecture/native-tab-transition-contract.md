# Transição correlacionada de aba no Rust/SDK — 8.2 parcial

## Autoridade existente e estado preservado

`agent.native-tab-transition.v1` acrescenta `agent_transition_tab`, a20ª operação do protocolo v2. A capacidade anuncia suporte ao contrato, não disponibilidade de ativação no host. O dispatcher continua sem oferecer `tab_activate` ao planejador; sua ligação física a CDP/chat/privacidade ainda precisa ser implementada e comprovada.

O pedido contém task ID e o pacote nativo fechado já existente. O destino deriva exclusivamente da ação `tab_activate` efetivamente proposta, autorizada e admitida uma vez na pending_action Rust. O inventário precisa mostrar origem e destino e identificar o destino como ativo. Nenhum campo livre de perfil/janela/destino ou texto de página concede transferência.

A transição só ocorre depois do recibo operacional v2 exato, com status dispatched/succeeded e avaliação de efeito ainda pendente. Tarefa, perfil, janela, revisão, geração/fingerprint anteriores, action ID, digest e expectativa precisam coincidir. Ações não autorizadas, ainda pendentes, falhas/incertas, outro tipo de ferramenta, objetivo alterado, tarefa inativa e destino pertencente a outra tarefa ativa são recusados. A operação não executa a ativação física.

O serviço muda somente o vínculo de aba e invalida referências DOM/URL atuais e proposta de conclusão/reconciliação antigas. Mantém identidade/objetivo/revisão, histórico, ledger, contadores e orçamento. A observação de origem permanece como evidência anterior da ação; não vira observação do destino. O ledger conserva a proveniência de origem. A correlação de efeito aceita essa origem histórica somente quando a autoridade da ação exata comprova a transferência para a aba atual.

## Nova observação e entrega independente

Depois da transição, observação da aba antiga é recusada. A aba de destino precisa fornecer geração maior, conteúdo atual e inventário nativo correlacionado. A autoridade só admite essa diferença de aba depois do vínculo explícito, sem permitir mudança de perfil/janela. O SDK exige seu recibo aceito para enviar pacote cujo before pertence à origem e cuja observação pertence ao destino.

Após o vínculo aceito, um readback unavailable pode acompanhar a observação do destino para conservar a incerteza; ele não cria transferência e nunca confirma efeito/entrega. A barreira de efeito continua ativa. Nem a operação de transferência nem seu ACK confirmam efeito/objetivo. Avaliação independente usa o novo inventário; pixels da página não substituem prova de UI nativa. Somente depois da avaliação de efeito aceita a entrega pode ser reconciliada com o objetivo original. Nova proposta executável invalida o recibo de transferência do SDK, e a próxima admissão cria autoridade própria.

## ACK, concorrência e resposta perdida

A resposta fechada contém before, action ID, digest e aba destino. O SDK valida todos antes de promover ACK, recovery metadata ou eventos. A exceção à imutabilidade de aba só vale para esta operação, com origem conhecida e destino explícito; geração, fingerprint e revisão precisam continuar os mesmos. Mudança concorrente e resposta antiga não restauram escopo anterior. Negociação ausente impede IPC pelo método público.

Se o ACK se perder, o mesmo pacote canônico pode recuperar o recibo já comprometido antes de qualquer nova observação. Essa consulta não repete efeito físico, autorização, orçamento nem mutação de escopo. A autoridade guarda apenas os bytes canônicos limitados do inventário, em memória, para comparação exata. Pacote alterado ou pedido depois de nova observação não renova a transferência. Um SDK que já aceitou o destino recusa repetir a transição a partir da origem; resposta tardia do pedido expirado é ignorada.

## Prova e continuidade

Produtor Rust: proposta por provider HTTP de fixture → autorização → admissão → recibo operacional → transição → nova observação de destino → avaliação de efeito → conclusão. Adulterações de identidade, destino ocupado, pedidos antecipados, metadados alterados, origem antiga e nova ação antes da avaliação são recusados. ID, revisão, histórico e orçamento são preservados; atribuição do ledger permanece na origem. Recuperar o recibo idêntico não executa outra transição.

Consumidor SDK: resposta/ACK adulterados, capacidade ausente, contexto concorrente, recibo aceito, cópia defensiva, nova observação e ACK perdido/tardio. O round-trip com SDK compilado/binário release percorre20 operações e a avaliação na nova aba com recibos/inventário sintéticos; **não há ativação física de navegador nesse harness**. Regressões Electron do fechamento de outra aba e do runtime geral são registradas separadamente.

Continuar8.2 ligando serviço compartilhado de ativação, conexão CDP, callbacks de atividade/cancelamento, entradas privadas e eventos/UI da mesma tarefa. Depois completar criação, fechamento da própria aba com transferência/término, observação nativa geral, recuperação e destinos/entregas de arquivo/PDF/clipboard/share. O contrato atual não habilita esses caminhos nem fecha8.2/2.6, journal7.x, qualidade/aceitação9.x ou distribuição10.x. Progresso18/55 e10/40/13 origens preservados; aceite not-attested.
