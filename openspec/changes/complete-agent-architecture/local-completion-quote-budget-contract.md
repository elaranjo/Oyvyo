# Orçamento de citação na geração local — 5.3/5.4 parciais

A gramática local limita quote a 512 caracteres. Esse é um limite de geração da
citação, sem truncar a observação, a leitura estrutural ou o texto da resposta.
Answer conserva seu limite anterior de 4.000 caracteres. Providers externos e
o parser host/Rust conservam os contratos anteriores. Quote nula continua
permitida somente nos ramos existentes; o limite não cria nova autoridade.

O motivo é uma falha observada com o Qwen0.5B real: repetição em quote esgotava
os 1.536 tokens de saída antes de produzir answer/fechar JSON. No diagnóstico
longo comparativo, o baseline consumiu cerca de 8,7 s e deixou JSON incompleto;
com maxLength=512, o mesmo modelo/schema/contexto produziu JSON fechado e o fato
37 em cerca de 2 s. Trata-se de uma amostra de desenvolvimento, não de baseline
estatística ou orçamento de desempenho aprovado. O fato foi observado na página;
a citação escolhida continuou sendo texto de preenchimento, sem comprovar
fundamentação semântica por si só.

Os controles curtos não mostraram melhora: as duas variantes retornaram pending
com answer=null em três pedidos respondíveis. Uma orientação adicional de
resposta imediata também falhou e inventou uma citação no caso de síntese.
O controle separado answer-only copiou a pergunta em dois casos e respondeu ao
caso negativo. Essas variantes de prompt/arquitetura NÃO foram aplicadas.
Os produtores, entradas e saídas anteriores estão preservados em
`docs/evidence/complete-agent-architecture/completion-quote-bound-diagnostic/`.

A mudança aplicada aborda apenas o esgotamento por repetição da citação. Não
converte pending em complete, não usa explanation como resposta, não normaliza
confidence fora do contrato e não aceita citação inventada. O corpus conhecido
é repetido com runtime/Chromium/CDP/Rust/Qwen reais e regras de qualidade intactas;
previouslyExecutedCorpus=true deixa explícito que não é holdout novo. Nenhuma
reprovação de qualidade é convertida em sucesso por redução de tokens.

Prova corrente e limitações ficam no selo
`docs/evidence/complete-agent-architecture/local-completion-quote-budget/validation.json`.
Permanecem 31/55 tarefas, 24 abertas, classificações 18/32/13 e not-attested.
5.3, 5.4, 9.4 e demais critérios de qualidade/recursos/distribuição continuam
pendentes. Modelo, pesos, permissões e orçamentos de ação/contexto são os mesmos.
Sem cloud, download, troca de modelo, commit, assinatura ou publicação. Seguir
no Mac conforme autorizado; os gates externos continuam ausentes.

Resultado corrente do corpus conhecido: nove de nove execuções reprovadas,
zero falso sucesso, zero conclusão indevida aceita e zero entrega falsa aceita.
O processo terminou com exit=1 pelo gate de qualidade, preservado como falha.
Foram observados pending sem resposta apesar de fato disponível, citação copiada
da pergunta e confidence=100; validações continuam recusando saídas inválidas.
O progresso mecânico de geração não fecha o critério semântico do produto.
