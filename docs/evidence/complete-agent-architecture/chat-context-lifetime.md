# Contexto de chat por aba e grupo

Em 26 de novembro de 2026, o Oyvyo empacotado para macOS arm64 foi exercitado com perfis temporários, pelo IPC público do navegador. Um provedor HTTP local simulado respondeu conforme as mensagens efetivamente recebidas. O ensaio verificou o texto exibido no painel e o histórico retornado pelo processo principal.

| Operação | Resultado observado |
| --- | --- |
| Registrar “âmbar” em uma aba e criar um grupo com ela | O grupo começou com a conversa vazia. |
| Registrar “cedro” no grupo e fazer a pergunta em outro membro | A resposta recuperou “cedro”. |
| Retirar a primeira aba do grupo e perguntar pela palavra pessoal | O painel recuperou “âmbar”. |
| Fechar a primeira aba e recarregar a interface da segunda | A conversa do grupo continuou visível com “cedro”. |
| Reabrir o mesmo perfil após encerramento, com restauração de sessão | A aba voltou com sua URL e seu grupo. O histórico estava vazio. |
| Interromper o processo de teste e reabrir o perfil | A aba agrupada também voltou com o histórico vazio. |

As regressões de chat também cobrem uma aba alheia ao grupo, a abertura de uma nova aba na mesma URL e um pedido de ação que referencia um endereço informado vinte mensagens antes. O executor recebe o pedido atual e o trecho citado em campos distintos. O teste Rust verifica que esse trecho fica disponível ao planejamento em memória e fica fora do registro de recuperação.

O ensaio com provedor simulado mede o encaminhamento das mensagens. A qualidade da escolha de um resultado de busca e de seu resumo pelo modelo real continua sendo uma verificação separada.
