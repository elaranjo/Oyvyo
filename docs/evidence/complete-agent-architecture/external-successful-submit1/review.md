# Envio bem-sucedido em formulário sintético

Nos três processos, `deepseek-v4.1-flash:cloud` via Ollama preencheu a descrição solicitada, submeteu uma vez e respondeu com o protocolo apresentado depois do envio. Cada registro mostra um evento de submit confiável, dois cliques, revisão semântica e confirmação no ChatPanel. Foram observadas 27 chamadas sem imagens. A fixture aprovou programaticamente a digitação e o clique sensível de envio na aba sintética.

A página simula o recebimento e exibe recibo fixo após o submit; não existe serviço remoto real. O código da fixture marca entrega após qualquer submit, independentemente do valor do campo: a correspondência exata da descrição foi conferida separadamente nos três registros de input, não é garantida pelo critério automático isolado. As avaliações usam o mesmo formulário do ensaio de falha e candidato com gate experimental; não constituem holdout independente ou qualificação geral da conclusão.
