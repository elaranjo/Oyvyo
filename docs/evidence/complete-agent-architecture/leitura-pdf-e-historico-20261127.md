# Leitura de PDF e retomada pelo histórico

## Pesquisa real no Oyvyo para macOS arm64

O painel usou OpenAI com `gpt-5-mini`. O pedido foi “Pesquise sobre coalas, no google, acesse o quinto link dos resultados e faça um resumo sobre o conteúdo.”

A pessoa resolveu a verificação do Google. O agente continuou na mesma aba e com a mesma tarefa (`task-1795783519217-0u8fo7`). Uma observação independente no navegador registrou a ordem dos links com título nos resultados orgânicos. Os cinco primeiros títulos capturados, na ordem exibida, foram

1. Coala – Wikipédia, a enciclopédia livre
2. Coala: habitat, alimentação, ameaças - Brasil Escola
3. Os coalas possuem uma adaptação incomum que ajuda ...
4. 8 curiosidades interessantes sobre os coalas
5. Coala - Science4you

O evento de clique nativo correspondeu ao quinto título. A aba carregou o PDF “Coala” da Science4you. O resumo exibido mencionou as florestas de eucaliptos, a alimentação e os dedos oponíveis. Conferimos esses trechos diretamente nas páginas 3 e 6 do PDF. O chat exibiu a fonte e a marca “Task completed”. O texto do chat coincidiu com o da mensagem concluída na aba de origem. [PDF da Science4you](https://www.science4you.pt/manuais/5031923871052.pdf)

Repetimos o pedido na build final, na tarefa `task-1795784415630-du5q79`. O registro independente do clique voltou a apontar para o quinto resultado. O painel exibiu o resumo em português, o título “Coala”, a URL do PDF e o estado de conclusão. O texto renderizado coincidiu com a resposta registrada pelo Oyvyo.

![Resumo e conclusão no chat da build final](./chat-coalas-quinto-resultado-20261127.png)

Uma rodada anterior entrou na área Shopping e foi cancelada. A escolha da coleção de links pelo modelo ainda pode variar.

## Retomada no mesmo chat

Depois do resumo, navegamos para `https://example.org/` na mesma aba e enviamos “Reabra o documento que você resumiu no turno anterior e diga quem assina o texto. Consulte a fonte para conferir a autoria.” O agente reabriu o PDF citado no histórico e respondeu “O texto é assinado por Flávia Leitão.” A página 2 do PDF identifica Flávia Leitão como autora e Ana Garcia como revisora científica.

O identificador da aba foi `tab-1795784405879-stv2oj00y` nos dois turnos. As mensagens anteriores conservaram seus identificadores e textos. Conferimos separadamente no painel a resposta de cada turno e seu respectivo selo “Task completed”. Na resposta de autoria, a URL apareceu duas vezes, com e sem o parâmetro de acompanhamento.

![Resposta sobre autoria após reabrir o PDF pelo histórico](./chat-coalas-retomada-20261127.png)

## Cobertura da leitura

O teste nativo `src/scripts/verify_pdf_page_read.cjs` serve documentos diferentes no mesmo endereço sem extensão. O leitor recupera o texto do documento carregado, identifica a página contendo apenas uma figura e o servidor confirma a contagem de requisições. A extração usa a camada de texto do PDF. OCR, documentos protegidos por senha e formulários interativos ficam fora dessa leitura.

A build macOS arm64 usada na última rodada tem SHA-256 `e465af7f3bb51ebc24d337f989b96b65693d4da2bd87026ca731b3bbeaea18af` para `app.asar`. A verificação de recursos do pacote e os 46 testes selecionados do protocolo e da gramática Rust passaram. A checagem global de tipos ainda aponta os mesmos dez diagnósticos nos testes observados no commit de referência `8549f03`.
