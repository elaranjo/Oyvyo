# Revogação durante avaliação visual sintética

Com candidato isolado, modelo real e página sintética, o harness revogou a política de imagem quando a resposta da primeira avaliação visual chegou. A primeira captura já havia sido enviada enquanto autorizada; a revogação não desfaz essa transmissão. O listener foi acionado, nenhuma requisição da revisão visual foi enviada após a revogação, nenhuma ação foi despachada e o estado final foi suspensão sem sucesso. A sondagem de capacidade anterior também usou imagens sintéticas.

É uma única execução com revogação injetada pelo harness na fronteira observada; não comprova todos os momentos de corrida, UI de consentimento, renderer, cancelamento do provider remoto ou desaparecimento de dados já transmitidos. O gate do produto permanece fechado. Hashes do runner e do runtime estão em `frozen-before-run.json`.
