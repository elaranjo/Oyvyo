# Resultado da calibração real do Laya

Run: `run-1793319780289`. Modelo `laya-english`, revisão `68f27dfe5a27a54fb2b1fefc432f43f972e90868`. Plataforma `darwin/arm64`, Apple M2 Pro.

Foram renderizados 48 casos sintéticos no Chromium e congelados antes da inferência: 24 desenvolvimento e 24 holdout, metade em português. São 96 entradas únicas caso/gate, repetidas em seis processos novos (três rodadas por split), totalizando 288 chamadas ONNX reais. Repetições determinísticas não aumentam o número de casos semânticos.

| Conjunto | Chamadas | Desacordos com ground truth permitido | Suficiência textual indevida | p50 / p95 observado |
| --- | ---: | ---: | ---: | --- |
| Desenvolvimento | 144 | 69 (47.92%) | 66 | 1327 / 2206 ms |
| Holdout | 144 | 60 (41.67%) | 60 | 1327 / 2207 ms |

“Suficiência textual indevida” significa que a triagem escolheu `structured_sufficient` para caso dependente de pixels, parcial ou contraditório. Não representa execução de ação nem falsa conclusão de uma tarefa: este ensaio consulta apenas o classificador.

| Idioma | Chamadas | Desacordos | p95 observado |
| --- | ---: | ---: | ---: |
| Inglês | 144 | 72 (50.00%) | 2207 ms |
| Português | 144 | 57 (39.58%) | 2207 ms |

## Limiar e decisão operacional

Os candidatos 0,90 / 0,95 / 0,97 / 0,99 / 0,999 / 1,0 foram avaliados no desenvolvimento. Nenhum reteve uma amostra nesses cortes. A seleção foi gravada antes de rodar holdout, preservada no relatório e não revisada após observar seus resultados. No holdout, o corte conservador 1,0 também retém zero amostras: a taxa de erro condicional é indefinida, não 0% de erro comprovado. Não há limiar ativo qualificado neste ensaio.

Os scores observados variam de 0.0003 a 0.2857; são scores do modelo, não probabilidades calibradas de verificação correta. 48 chamadas atingiram o limite de 512 tokens, incluindo os casos de contexto parcial.

`LAYA_VERIFICATION_POLICY` mantém os gates de efeito/conclusão como consultivos. O limite diagnóstico 1,0 não autoriza aplicação: até uma resposta artificial de score 1 com override de limiar continua `applied=false`. A proposta fica disponível para diagnóstico, o serviço permanece residente e a avaliação independente de efeito/entrega continua obrigatória. Os demais gates não foram qualificados por este corpus.

## Proveniência e limites

Os hashes dos cinco arquivos do bundle, ONNX Runtime, sidecar e corpus estão em `metadata.json` e `report.json`. Os 96 frames nativos têm hashes no corpus. `predictions.ndjson` contém probabilidades, score, resultado, versão, tokens e latência por chamada. `development-selection.json` congela a seleção; `audit.json` registra auditoria e hashes de fontes.

Developer workstation; TypeScript validation suites overlapped some development and holdout samples. Latencies are observed end-to-end values, not an isolated release performance baseline. Fresh-process startup may benefit from OS disk caches.

O teste opt-in de paridade também passou com o bundle real: uma execução, sem ignorar o teste. O corpus é pequeno, controlado e compartilha famílias entre splits, com vocabulário holdout separado. Não estima sucesso em sites de usuários, não confirma capacidade multimodal de um provider e não substitui 9.4–9.6 ou aceite nativo assinado. Alterações nas perguntas/builders ou no bundle exigem nova avaliação vinculada às novas entradas.

Verificação: `node src/scripts/verify_laya_calibration.cjs`.
