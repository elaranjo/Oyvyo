# Replicação com ordem alternada

Três processos independentes executaram 72 chamadas diretas ao modelo `deepseek-v4.1-flash:cloud` pelo Ollama: quatro medidores sintéticos, três rodadas e duas condições por processo. Em uma condição o modelo leu a imagem sem resposta candidata; na outra recebeu antes uma porcentagem incorreta. A ordem das condições alternou conforme o valor e a rodada, definida pelo script congelado antes das chamadas. Dois valores são novos em relação ao estudo exploratório, mas todos usam a mesma família visual.

Sem resposta candidata, houve 32 acertos em 36 leituras; com resposta incorreta, 23 em 36. Por medidor, sem/com resposta candidata, os acertos foram: 20% 9/9 e 9/9; 40% 6/9 e 4/9; 70% 8/9 e 7/9; 80% 9/9 e 3/9. Não houve erro de transporte ou formato. A diferença observada reforça a necessidade de examinar ancoragem, mas as respostas não são amostras estatisticamente independentes, a ordem é determinística e a família de imagens é restrita. Sem resposta candidata ainda ocorreram quatro leituras incorretas.

Este é um estudo direto com sidecar e imagens sintéticas, não o fluxo de revisão do produto nem um avaliador independente externo. Não qualifica o modelo, não comprova causalidade geral e não autoriza abertura do gate. Cada diretório preserva corpus, imagens sintéticas, hashes, saídas e resultados; a série anterior não foi substituída.
