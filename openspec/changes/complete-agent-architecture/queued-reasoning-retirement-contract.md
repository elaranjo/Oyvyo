# Retirada imediata de contexto na fila — 4.7 parcial

O critério de recursos limitados por chamada exige retirar evidência cancelada, inclusive quando a inferência anterior ainda não devolveu o controle. Em EmbeddedModels.runReasoning, a entrada anteriormente guardava snapshot de mensagens/schema até alcançar a barreira serial, apesar de o chamador já ter recebido AbortError ou TimeoutError.

Agora o snapshot é opcional: cancelamento anterior ao despacho remove imediatamente a referência e os listeners do chamador; a barreira só transporta um marcador sem payload. No despacho, a posse passa para a chamada SDK; cancelamento em voo continua esperando a reconciliação do SDK, sem liberar antecipadamente a posse nativa. A finalização também limpa o snapshot em caminhos de erro.

O contador conserva entradas aposentadas até a barreira drenar, mantendo o teto de oito. Liberar esse contador antes permitiria acumular marcadores ilimitados atrás de uma inferência presa. O teste unitário verifica sete cancelamentos atrás da primeira chamada, listener removido imediatamente, nona admissão recusada, nenhum RPC cancelado e reuso após drenagem. Os testes existentes preservam snapshot imutável e serialização de cancelamento em voo.

## Prova e limites

verify_queued_reasoning_retirement.cjs executa o módulo realmente compilado em Node com --expose-gc, SDK controlado e primeira chamada mantida pendente. Observa por WeakRef o schema copiado via JSON.parse, restaura o parser antes de aguardar e exige controle positivo de retenção antes do cancelamento. Depois exige coleta antes de resolver a primeira chamada, identidade AbortError/TimeoutError, nenhum despacho do pedido cancelado e chamada nova bem-sucedida após drenar.

Os bytes compilados anteriores são selecionados explicitamente com a mesma resolução de dependências e preservados em embedded-before.js. Ambos os casos reproduzem retenção anterior; três processos atuais devem passar os dois casos. A observação direta é de alcançabilidade do schema; a retirada das mensagens compartilha a mesma referência snapshot, conferida no código. Não mede RSS, memória de arenas, inferência real, browser, imagens ou processo Windows. Não promete que a coleta de lixo de produção ocorrerá imediatamente; a garantia é remover a referência que a fila possuía.

Mantidos Qwen0.5B e critérios integrais: 30/55 tarefas,25 abertas;18/32/13 origens,124cenários/63critérios;not-attested. A tarefa4.7 permanece aberta para matriz integral de workers/buffers/recursos, assim como os gates reais e de distribuição. Nenhum checkpoint promovido por prova de componente.

Regressão adicional: um processo Electron com host de chat, SDK/Rust e Qwen0.5B reais repetiu startup compartilhado/cancelamento do último dono e inferência JSON, sem barreira artificial de resposta/load. Registro de shell/intent é fixture; não prova painel principal renderizado nem qualidade holdout. Produtor terminou com código0 e emergencyCleanup0. Typecheck e lint direcionado passaram;49testes do módulo e4155testes/220arquivos na suíte completa. Rust/binário permaneceram idênticos ao predecessor, cujos558testes/9ignorados são históricos, não repetidos aqui.
