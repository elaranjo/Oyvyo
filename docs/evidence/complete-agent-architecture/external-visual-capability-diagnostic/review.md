# Diagnóstico da variabilidade da capacidade visual

Três processos independentes do sidecar geraram nove pares aleatórios de retângulos sintéticos. O proxy somente encaminhou as requisições e registrou hashes, cores extraídas das próprias imagens sintéticas e respostas; as nove respostas corresponderam exatamente ao resultado independente, e os três processos declararam capacidade visual. Não foram transmitidas páginas ou capturas do usuário.

Na rodada anterior `../external-visual-review-candidate3/`, uma resposta de sondagem estava envolvida em delimitadores Markdown. O contrato do sidecar usa `serde_json::from_str` no texto integral, portanto essa resposta não é JSON válido para o contrato. Isso é uma causa observável de recusa daquela resposta; como a rodada anterior não registrou a verdade das cores, esta análise não estabelece se suas demais respostas eram corretas. A recusa fechada preserva a proteção e não deve ser contornada simplesmente aceitando qualquer texto.

As nove respostas novas não anulam a falha anterior e não constituem qualificação de conclusão visual, chat, contexto concorrente ou cobertura de páginas holdout. Runner, sidecar e entradas foram congelados antes de cada teste; o modelo e o endpoint constam em `frozen-before-run.json`.
