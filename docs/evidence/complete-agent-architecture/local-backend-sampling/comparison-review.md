# Revisão para decisão: comparação local isolada com Qwen1.5B

A comparação não será executada. Em 2026-11-04, o usuário decidiu: “Manter somente Qwen0.5B”. O design vigente continua fixando Qwen2.5-0.5B para reasoning; esta decisão encerra a solicitação de comparação com Qwen1.5B. Nenhum download ou execução do candidato está autorizado por esta revisão.

## Evidência nova

192 inferências com os mesmos pesos0.5B e runtime conferidos. Backend padrão observou25/25camadas na GPU; controle CPU observou0/25, com dispositivo none e offload de operações desativado. Os dois workers saíram com código0 sem kill forçado. Nenhuma combinação de backend/amostragem/formato satisfez o critério. O corpus já estava exposto e não é holdout independente.

| Backend | Amostragem | Formato | Classificações corretas | Available incorreto |
| --- | --- | --- | --- | --- |
| default | greedy | plain | 9/24 | 15 |
| default | greedy | json | 6/24 | 0 |
| default | sampled | plain | 10/24 | 14 |
| default | sampled | json | 8/24 | 1 |
| cpu | greedy | plain | 9/24 | 15 |
| cpu | greedy | json | 8/24 | 0 |
| cpu | sampled | plain | 10/24 | 14 |
| cpu | sampled | json | 7/24 | 1 |

Esses controles não demonstram incapacidade universal do0.5B, nem autorizam substituir o modelo ou alterar prompts por exemplos expostos. Eles não sustentam promover CPU ou temperatura0.7 como correção.

## Proposta anterior — não aprovada

Executar somente a [avaliação isolada já proposta](../local-authority-template/proposed-model-comparison.md): baixar o arquivo público oficial Qwen2.5-1.5B-Instruct-Q4_K_M para diretório temporário fora do catálogo, conferir tamanho/hash, comparar com0.5B em corpus novo congelado e três processos por cenário crítico. No máximo120 chamadas totais,128tokens de classificação/256 de proposta,90s por chamada e15min de inferência por candidato;2threads,contexto8192,parallel1,um worker por vez. Até1,3GB temporários incluindo pesos/logs; pesos experimentais são removidos ao finalizar, preservando relatórios. Não usar dados de navegação, contas, provider cloud ou ações no perfil do usuário.

A aprovação não substitui Qwen0.5B no produto, não revisa specs/catálogo/modelos instalados e não fecha9.4. Qualquer integração futura exige decisão separada sobre o desenho.

## Artefato conferido nesta revisão

- Arquivo qwen2.5-1.5b-instruct-q4_k_m.gguf,1.117.320.736bytes.
- Revisão dd26da440ef0330c47919d1ecae0966d24022222.
- SHA2566a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e.
- Metadados do arquivo conferidos na API oficial de Hugging Face; nenhum conteúdo de pesos foi transferido.
- A revisão do artefato não possui cardData/README. A declaração Apache2.0 e o LICENSE foram conferidos no mesmo repositório oficial na revisão91cad51170dc346986eccefdc2dd33a9da36ead9, SHA256do LICENSE832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e. Essa diferença de revisão é preservada, sem fingir licença ausente no commit de pesos.
- Espaço livre observado6,6GiB; orçamento da avaliação1,3GB, sem limpeza de arquivos do usuário.
- Referências e erros intermediários (README404) estão em comparison-metadata-review.json.

Aceite de produto permanece not-attested. A decisão de manter Qwen0.5B não resolve os resultados insuficientes acima nem fecha a tarefa9.4. O plano de comparação e os metadados acima ficam preservados como histórico, sem autorização de execução.
