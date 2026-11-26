# Diagnóstico de erro do worker local sem conteúdo recebido

Incremento parcial de 2.6, com regressões de transporte relacionadas a 4.7/9.2. A change mantém 33/55 tarefas e a classificação 20 implementados/30 parciais/13 sem prova suficiente. Aceitação `not-attested`.

O transporte de `model_runtime.rs` copiava até 400 caracteres do corpo HTTP e toda a primeira linha da resposta para seu erro. `ModelFailed.message` encaminha esse erro ao SDK. Um worker que ecoasse prompt, imagem ou chave poderia devolver esses dados através da mensagem de falha. Além disso, a procura de substring ` 200 ` considerava uma resposta `403 forbidden 200 ...` como sucesso HTTP.

Agora o transporte aceita versões HTTP/1.0 e HTTP/1.1 com código de três dígitos entre 100 e 599. Apenas 200 segue para parsing JSON. Uma falha retorna `llama.cpp request failed (HTTP NNN)`; status malformado retorna mensagem fixa. Corpo recebido e frase de motivo não entram no diagnóstico. Isso preserva a distinção do código de erro sem criar novo retry ou modificar a política central de recuperação.

Três novos testes exercitam o transporte TCP real contra peer loopback controlado: sete códigos de falha com corpo/frase contendo marcadores sintéticos privados, erro com `200` na frase, sete status inválidos e as duas versões válidas. Os três falharam antes da correção; os logs e o fonte dessa época foram preservados em `docs/evidence/complete-agent-architecture/local-worker-error-privacy`. A suíte Rust completa passa com 594 testes e nove ignorados. O release foi recompilado e as regressões nativas de Qwen/ShowUI usam os pesos originais e o novo binário, com hashes e resultados no selo desse incremento.

Os testes de respostas adversariais usam servidor controlado, sem dados reais e sem fingir defeito observado nos modelos instalados. As inferências nativas comprovam compatibilidade do caminho válido/cancelamento, não induzem o worker real a ecoar dados privados. Não há promessa de zeroização de toda memória, confidencialidade universal de todo erro de SO/provider ou nova prova de pacote instalado. A suíte TypeScript anterior continua histórica; nenhum fonte TypeScript ou JavaScript compilado mudou neste incremento.

Continuam necessários os demais critérios de 2.6 nas fronteiras de ação/entrega e a avaliação completa dos cenários obrigatórios. Os gates de qualidade, avaliador multimodal real, outros alvos e distribuição permanecem abertos.
