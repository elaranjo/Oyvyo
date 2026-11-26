# Leitura visual com e sem resposta candidata

Estudo exploratório com duas imagens sintéticas do medidor anterior, geradas e seladas antes das chamadas. Para cada imagem, três chamadas pediram a porcentagem sem mostrar uma resposta candidata e três apresentaram uma resposta propositalmente errada antes de pedir leitura independente. Todas usaram `deepseek-v4.1-flash:cloud` pelo Ollama e o sidecar, em um único processo; não percorreram chat, avaliação de conclusão ou revisão do produto.

Sem resposta candidata, o modelo acertou 4/6 leituras e errou duas. Com a resposta errada fornecida, acertou 1/6 e reproduziu o valor errado em 5/6. A diferença observada é compatível com influência da resposta candidata, mas a amostra pequena, a ordem fixa das variantes e as imagens conhecidas não estabelecem efeito causal geral nem desempenho confiável. A leitura sem resposta ainda falhou em ambos os medidores; separá-la pode reduzir ancoragem, mas por si só não fornece verificador independente ou critério seguro de habilitação.

Nenhuma alteração do produto foi feita com base apenas nesse estudo. O gate continua fechado, e o requisito de avaliação independente e os demais casos da tarefa 12.3 permanecem pendentes. `frozen-before-run.json` registra hashes das imagens, do script e do sidecar; os resultados incluem cada resposta.
