# Leitura integral da fonte antes do resumo

Oyvyo para macOS arm64, build `20261127.174837.926`, OpenAI `gpt-5-mini`, 27 de novembro de 2026.

O pedido partiu de uma Nova Aba. O observador de teste registrou os títulos de resultados orgânicos na ordem exibida e o evento de clique recebido pelo documento. O agente escolheu e abriu o resultado, leu a fonte e respondeu no mesmo chat a partir de uma única mensagem do usuário.

| Posição | Título na hora do clique |
| --- | --- |
| 1 | Coala – Wikipédia, a enciclopédia livre |
| 2 | Coala: habitat, alimentação, ameaças - Brasil Escola |
| 3 | Coala: características, reprodução, habitat e curiosidades |
| 4 | Coala - Science4you |
| 5 | 8 curiosidades interessantes sobre os coalas |

O clique atingiu **Coala - Science4you** na posição 4. Na [fonte aberta](https://www.science4you.pt/manuais/5031923871052.pdf), a leitura utilizada na chamada que produziu a decisão de conclusão continha os mesmos 6935 caracteres (unidades UTF-16) e 7144 bytes do texto observado na aba. O envio foi integral, em ordem. O SHA-256 conferido foi `54bec18bd547539c8f06dc36a0302cf05cb641662b1ba629647ef6dd2c933caa`. O painel exibiu o resumo em português e a marca **Task completed**. [Captura do chat](./chat-coalas-leitura-integral-20261127.png)

## Verificações complementares

- No [artigo original do BiologiaNet](https://www.biologianet.com/biodiversidade/coala.htm), uma segunda comparação encontrou o texto inteiro do corpo renderizado na mensagem enviada ao provedor, incluindo o último parágrafo. Foram 7070 unidades UTF-16 e 7314 bytes. SHA-256 `c74842edbe524aa7fa7d6b4435f3b2802432dd3a8811cdf7ff464047a5d516d9`. O chat concluiu o resumo. A medida cobre o documento principal, sem os quadros externos inacessíveis.
- O arquivo aberto na rodada final tinha 16 páginas, conforme a contagem independente no PDF recebido pelo Chromium. O texto extraído sem truncamento e o enviado à OpenAI tiveram os mesmos 7.144 bytes e SHA-256 `54bec18bd547539c8f06dc36a0302cf05cb641662b1ba629647ef6dd2c933caa`. A conferência cobriu o texto extraível e a entrega no chat.
- Houve tentativas intermediárias em que o agente clicou no controle de navegação “Imagens”. Elas não foram contadas como aprovação.
