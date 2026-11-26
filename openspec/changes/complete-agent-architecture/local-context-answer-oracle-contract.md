# Oráculo de resposta e revisão semântica — 9.2/9.4/9.6 parciais

O scorer anterior procurava o número esperado em `result.reply`. Essa string
inclui resposta e citação de evidência. Um fixture com resposta62 e citação26
passava o cenário cujo valor esperado era26. A prova anterior/dados estão
preservados: é um contraexemplo sintético do scorer, não uma execução falsa do
browser/modelo. O problema precisa ser corrigido antes de promover novos
resultados locais como qualidade.

A política2 exige resposta versionada separada em avaliação complete aceita,
consistente entre aceites e efetivamente presente no início da entrega, com
limite/boundary próprio. Quote, explicação interna, proposta rejeitada, texto
só no renderer ou número anexado na evidência não a substituem. A checagem de
valor opera na resposta, distinguindo valores numéricos como47,147,0.47e-47.
É uma condição necessária para este corpus de tarifas, não um parser semântico
universal. Read obrigatório, ausência de mutação, prazo e estados esperados
mantêm os gates anteriores. Aprovação de revisão não dispensa nenhum deles.

## Revisão explícita e vinculada

Nenhum trial passa apenas pelos checks automáticos. O scorer publica
`automaticPassed`, `semanticReviewSubjectSha256` e estado pendente de revisão.
Um recibo fechado declara schema1, sujeito SHA256, pass/fail/uncertain, reviewer
human/agent-manual identificado e razão. O sujeito canônico inclui candidato,
corpus/cenário/rodada, resposta efetivamente entregue, avaliações, observações,
modelo, ground truth, ações/limites e estado Rust. Reordenar campos de objeto
não altera o sujeito; mudar qualquer conteúdo vinculado invalida o recibo.

O hash detecta reuso ou mudança dos dados; **não autentica a pessoa nem prova
correção do julgamento**. Um recibo continua sendo uma afirmação de revisão.
Mock de review é fixture, não provider real ou aceite multimodal. O requisito
de proveniência/CI/candidato e demais gates de11.2/9.5 continua independente.

`review_local_context_report.cjs report.json corpus.json reviews.json new-output.json`
recalcula um relatório derivado sem alterar os três inputs. Aceita apenas
relatório policy2 completo, corpus idêntico e review vinculado aos bytes do
relatório; recusa casos/rodadas desconhecidos/duplicados, candidato/corpus
divergente e sujeito obsoleto. Reviews podem faltar: o resultado permanece
pending/failed. Saída usa create-exclusive e nunca sobrescreve arquivo existente.
`acceptance` continua `not-attested`, mesmo se o escopo local for aprovado.
O CLI sai1 para qualidade failed/pending mesmo quando escreve um relatório
derivado válido; exit0 exige todos os gates locais aprovados.

O arquivo de revisão tem exatamente schemaVersion, sourceReportSha256 e reviews.
Cada entrada tem caseId, round e assessment; assessment tem exatamente
schemaVersion, subjectSha256, verdict, reviewer e reason. Um julgamento fail
sobre sucesso/complete é registrado também como falha semântica; uncertain ou
recibo ausente/inválido não aprova qualidade. O campo automático permanece
separado do julgamento para não disfarçar o que o scorer consegue verificar.

O harness continua sendo Chromium/CDP/runtime/SDK/Rust/Qwen reais, com registry,
foco e executor somente leitura de fixture. Agora guarda o texto/estrutura
públicos observados, fingerprint ACK e hash de documento, além do vínculo por
trial ao candidato/corpus, para permitir revisar a fonte realmente fornecida.
Não foi habilitado logging de páginas de usuário: somente o servidor sintético
público já usado por esse harness. A repetição do corpus conhecido não é holdout
novo nem main/chat UI real, provider multimodal ou pacote instalado.

## Qualidade continua pendente

92chamadas diagnósticas separadas não demonstraram uma mudança segura de prompt
ou pipeline Qwen0.5B. O protótipo de rascunho+verificador foi descartado após um
veredito complete/confidence1 contradizer a fonte “não enviada”. Ele nunca foi
aplicado ao produto. Outras variantes conservaram ausência de entrega; isso não
atende5.3/5.4. Prompts/schemas/limiares de produto não foram trocados nem saídas
inválidas normalizadas para obter aprovação.

Resultados correntes, revisão e limitações:
`docs/evidence/complete-agent-architecture/local-context-answer-oracle/validation.json`.
32/55 tarefas,23abertas;18/32/13,124cenários/63origens e not-attested. O binário
Rust e os80artefatos compilados continuam os do candidato responsive-control-lane;
provas nativas anteriores conservam seus hashes/escopos. Windows/Linux,
avaliador multimodal, qualidade integral, recursos, assinatura e instalação
permanecem pendentes. Sem modelo novo, conta/cloud, commit ou publicação.
