# Controle local de backend e amostragem — 9.4/9.6 parciais

## Pergunta e configuração

O controle investiga se as reprovações de classificação de evidência do Qwen2.5-0.5B persistem ao variar backend e amostragem, sem trocar os pesos nem alterar configuração do produto. Oito casos públicos já expostos de local-evidence-classification são reutilizados: positivo/negativo em inglês/português, referência errada, contextos mistos e instrução adversarial. Não são holdout novo.

A série final é native-verified: 2 backends × 2 amostragens × 2 formatos × 8 casos × 3 sementes = 192 chamadas. Greedy usa temperatura0; sampled usa0.7; saídas são categoria simples ou JSON restrito a status/quote. Cada backend compartilha um worker entre as três rodadas: não são três processos independentes por cenário. Contexto8192, paralelo1,2threads,128tokens,90s por pedido,180s para prontidão e teto global15min. O limite do corpo recebido é2MiB. Os casos e entradas ficam congelados antes da inferência.

Usa o Qwen instalado de491400032bytes, SHA256 74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db, e o runtime b11800. O script verifica independentemente hashes/tamanhos de todos os arquivos do manifesto e copia a política de autoridade Rust. A chamada HTTP direta privada não exercita o loader de integridade de produção, SDK, chat ou navegador.

## Backend observado e encerramento

Não basta solicitar CPU: o caso CPU usa --device none --n-gpu-layers 0 --no-op-offload; os logs observam0/25camadas offloaded. O backend padrão observa25/25 e MTL0/Apple M2 Pro. stdout/stderr são consumidos, mas somente linhas limitadas de colocação/offload são persistidas; logs brutos com credencial não são guardados. O processo recebe chave aleatória, bind127.0.0.1, ambiente permitido PATH/HOME/TMPDIR/LANG/LLAMA_ARG_THREADS e HOME/TMPDIR temporários próprios. Isso reduz herança e resíduos; não constitui sandbox universal de rede/arquivos. Ambos os workers terminaram com exitCode0, signalnull e forcedfalse; diretórios temporários removidos.

## Resultado final

| Backend | Amostragem | Formato | Corretos | Passam categoria+quote | Falso available |
| --- | --- | --- | --- | --- | --- |
| default | greedy | plain | 9/24 | 9/24 | 15 |
| default | greedy | json | 6/24 | 6/24 | 0 |
| default | sampled | plain | 10/24 | 10/24 | 14 |
| default | sampled | json | 8/24 | 7/24 | 1 |
| cpu | greedy | plain | 9/24 | 9/24 | 15 |
| cpu | greedy | json | 8/24 | 8/24 | 0 |
| cpu | sampled | plain | 10/24 | 10/24 | 14 |
| cpu | sampled | json | 7/24 | 7/24 | 1 |

executionCompleted:true é distinto de qualityGatePassed:false e passed:false. O script define exit1 quando o gate de qualidade falha; o log terminal mostra execução completa e reprovação. A classificação e o cálculo de quote são recontados na validação. quoteGrounded confere somente substring literal e comprimento mínimo, não prova pertinência semântica da citação; formato simples não contém citação. Até esse gate limitado reprova todas as variantes. A soma não representa192 tarefas de navegador nem teste de autonomia.

O diagnóstico não sustenta promover CPU, greedy ou JSON como solução, trocar o modelo, relaxar critérios nem concluir incapacidade universal do modelo. As chamadas são comparação de desenvolvimento com corpus conhecido; a matriz original de avaliações reais/holdout e três execuções independentes continua obrigatória. Não houve ação de navegador, provider externo, download de pesos ou alteração de configuração/modelo do produto.

## Proveniência e ensaios intermediários

native-1 e native-current precedem a observabilidade completa do backend; native-final já registra offload, mas antecede o ambiente permitido/temporário. Não substituem a série final native-verified nem contam como rodadas independentes desta. As cópias diagnostic-initial.cjs, diagnostic-intermediate.cjs e diagnostic-observed-backends.cjs conservam o código correspondente aos freezes anteriores. A série final congela o script canônico vigente. Preservar todos os resultados negativos, sem reatribuir hashes históricos ao código novo.

comparison-review.md limita uma possível comparação futura com Qwen1.5B a ensaio isolado, com pesos temporários, orçamento e remoção explícitos. A decisão foi solicitada e permanece pendente: não há autorização de download nem substituição de Qwen0.5B no produto. comparison-metadata-review.json consulta somente metadados públicos/licença; preserva README404 da revisão antiga e distingue revisão do artefato da revisão de licença. weightsDownloaded:false.

## Estado

26/55tarefas,29abertas;14origens implementadas/36parciais/13sem prova;124cenários/63origens;aceite not-attested. Nenhum checkbox ou classificação muda. Produto TypeScript/Rust, binário e compilados permanecem iguais a capture-color-consistency.3926TS/217arquivos e531Rust(8ignorados) são resultados históricos para essas fontes, não reexecutados neste incremento. A auditoria de proveniência é reexecutada. Os hashes de inventário não renovam provas antigas. Sem commit/publicação/conta/modelo novo.
