# Evidência tardia em campos já capturados — 3.2 parcial

## Lacuna corrigida

contextualExcerpt fazia seleção lexical apenas sobre as primeiras16000 unidades UTF-16, mesmo quando o chamador já possuía o campo sanitizado completo. O ranking de campos podia selecionar corretamente o textarea relevante na posição29, mas o recorte do valor excluía um fato posterior àquele prefixo. A cobertura declarava corte, porém a consulta continuava incapaz de recuperar o fato que já estava na memória transitória do host.

A seleção agora percorre a fonte recebida inteira. O orçamento do trecho de saída continua inalterado, inclusive para candidatos, escaping posterior e limites próprios de observação/SDK/planejador. Não amplia captura, quantidade de campos, payload, contexto de modelo, pesos ou autorização. A seleção permanece lexical, após sanitização; não é inferência semântica nem prova universal de pertinência. Ausência por corte continua sem provar ausência na página.

Uma linha longa também expôs desempate entre janelas de mesma relevância: a primeira continha os termos, mas cortava a parte final do valor. Uma janela igualmente relevante que alcança o final da linha integralmente, dentro do mesmo orçamento, agora recebe preferência. Não se juntam partes para inventar uma citação: cada janela provém de texto contíguo e a elisão/header continua explícita. Unicode e bytes UTF-8 válidos são preservados.

## Prova de regressão e execução nativa

Os testes iniciais de dois arquivos reprovam três casos: fonte tardia em linhas, prefixo longo e projeção do campo relevante. A extensão para fato dentro de uma linha sem quebras reprova separadamente o desempate, sem reduzir o requisito de preservar o valor completo. O resultado intermediário e os logs negativos ficam preservados. O conjunto final de74testes em5arquivos passa seleção, projeção, representação estrutural, citações e leitura ampliada. Os números completos finais são registrados no selo validation.json após execução.

verify_planner_field_projection.cjs recebe o modo isolado OYVYO_LATE_FIELD_CONTEXT=1. Três processos finais usam Chromium/CDP/BrowserManager/percepção/runtime compilado/SDK/Rust de release reais, diretórios e partição próprios, com planejador/avaliador simulados em loopback. Cada textarea tem46827 unidades; o fato público está no offset46801, além do prefixo anterior. O caminho confere valor físico atual, inclusão no primeiro campo relevante dentre30→20, projeção do avaliador de12campos e FIELDS recebido pelo planejador. O fato exato, incluindo acento e emoji, chega ao destino sob os mesmos limites. Um apiToken sintético não aparece em observação ou pedidos. Cada processo faz uma chamada de planejador e cancela depois da proposta wait, antes de qualquer ação ou screenshot, encerrando superfícies/sidecar/servidor e removendo temporários.

native-before é execução negativa com o compilado anterior: a página física contém o fato tardio, mas ele se perde na projeção antes do ACK da observação. Ela não chega ao avaliador/planejador. A fonte e o compilado anteriores de contextualExcerpt são preservados, com hashes congelados. O modo ordinário do harness conserva sua fixture existente; nenhuma prova histórica é atribuída ao candidato novo por rehash.

## Limites e continuidade

A varredura tem custo proporcional ao texto recebido. Campos de formulário no caminho atual ainda podem ser maiores que o teto do texto geral; este incremento não introduz um teto de captura para valores nem comprova orçamento de aquisição/CPU/RAM/cancelamento. Esses critérios continuam obrigatórios em3.3/4.7/10.7–10.8. Conteúdo ausente da captura, virtualizado ou inacessível não é recuperado pela seleção; limitações continuam explícitas. A ampliação não torna campos editáveis prova de submissão ou entrega.

Não fecha3.2, contexto de todos os avaliadores, síntese5.4, E2E de chat/UI ou qualidade com modelos reais. Fonte recebida integral não garante retenção pelo tokenizer/modelo. Não há inferência real nesta fixture, uso de provider cloud, modelo alternativo/download, conta, commit/publicação ou mudança do fechamento físico padrão. Qwen0.5B mantido por decisão explícita.

27/55tarefas,28abertas;16origens implementadas/34parciais/13sem prova;124cenários/63origens,not-attested. Nenhum checkbox ou classificação é promovido. O binário Rust e as fontes Rust não mudam neste incremento; testes534Rust anteriores são prova histórica do mesmo binário, não execução renovada.
