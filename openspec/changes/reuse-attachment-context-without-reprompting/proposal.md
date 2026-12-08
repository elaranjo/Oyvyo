## Why

Quem já anexou uma ficha precisa confirmar o compartilhamento a cada pergunta, e o agente pode voltar a transmitir páginas que já leu. Ao abrir o chat, o campo vazio pode ocupar a altura de várias linhas antes de o usuário digitar ou anexar algo.

## What Changes

- **BREAKING** — O ato de anexar um arquivo e enviar o pedido autoriza seu uso no trabalho pelo provedor configurado. Eliminar as caixas de confirmação de compartilhamento no primeiro uso, nas mensagens seguintes e na escolha automática de um leitor dentro do mesmo destino. A seleção continua local até o envio.
- Separar arquivos recém-anexados de fontes já incorporadas. Manter as fontes disponíveis por referência e reutilizar fatos com origem, página e cobertura. Uma pergunta que já pode ser respondida ou que não usa o arquivo deve gerar zero retransmissões do documento. Uma pergunta nova pode exigir somente o trecho, página ou imagem que falta.
- Manter essa continuidade após reabertura em perfis normais, inclusive se o original mudou de lugar. Retirar uma fonte revoga o acesso ao conteúdo e aos resultados derivados. As permissões para ações no site continuam independentes.
- Abrir o campo de mensagem na altura de uma linha, preservar a orientação atual e ajustar a altura ao texto digitado e à largura real do painel. Anexar um arquivo mantém a área de composição compacta quando ela está vazia.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-attachment-context` — Altura inicial do campo de mensagem e aproveitamento de leituras anteriores durante a conversa e a tarefa.
- `model-backends` — Autorização pelo envio do pedido com anexo, com controle interno sobre o destino e a representação entregues.

## Impact

Afeta o compositor do chat, o IPC de envio, a leitura e o armazenamento protegido dos anexos, a montagem do contexto para o agente e a verificação dos destinos no processo Rust. O aceite inclui observar o campo ao abrir o painel e medir o conteúdo efetivamente recebido por um provedor de teste em uma sequência de mensagens.
