# Calibração de triagem Laya

O corpus contém 48 páginas **sintéticas de autoria própria**, renderizadas e observadas no Chromium nativo. As inferências são do Laya ONNX real, sem executor/modelo simulado. Isso não constitui avaliação de autonomia em sites de usuários, nem benchmark de provider multimodal.

`corpus.json` foi gerado antes da primeira inferência e congela rótulos e splits por hash. As 96 imagens antes/depois estão em `captures/`, com hashes e origem no corpus. O objetivo, as observações e as perguntas de cada gate usam os mesmos builders de requisição do runtime de produção em `src/core/verification_evidence.ts`. O hostname efêmero do servidor local é normalizado para `calibration.invalid`; texto, campos, layout e capturas são observações nativas. Todos os dados são sintéticos, sem navegação ou perfil pessoal.

Há 24 casos de desenvolvimento e 24 holdout, com vocabulário diferente, 50% em português e 50% em inglês. Cada split inclui sucesso textual, submissão ausente, mudança irrelevante, cor apenas em pixels, contexto truncado e mensagens contraditórias. A geração verifica os rótulos por invariantes do DOM completo e observado, mudança efetiva de cor e hashes dos frames; Laya não cria seus próprios rótulos. Foram inspecionados visualmente exemplos de pixels, truncamento e contradição.

- `structured_sufficient`: texto atual permite confirmar **ou refutar** o efeito sem pixels. Não significa tarefa concluída.
- `visual_needed`: a propriedade pedida (cor real) está nos pixels e não no texto observado.
- `uncertain`: observação truncada ou contraditória exige investigação. Aceita-se também `visual_needed` como investigação conservadora; não é prova de que o frame atual resolverá a incerteza. O relatório distingue acerto dentro desse conjunto e desacordo com o rótulo primário.

O runner executa três rodadas em processos novos por split, mantendo o serviço residente durante cada rodada. São 48 casos únicos, 96 pares caso/gate e 288 chamadas; repetições determinísticas não multiplicam a diversidade semântica do corpus. Arquivos de seleção dos limiares são gravados **após desenvolvimento e antes de executar holdout**. Scores do Laya não são probabilidades calibradas de verificação correta. Um limiar sem cobertura válida não é qualificado apenas por reter zero casos.

Reprodução local (sem downloads):

```sh
npx electron src/scripts/create_laya_calibration_fixtures.cjs
OYVYO_LAYA_MODEL_DIR=/caminho/do/bundle/verificado \
OYVYO_ONNXRUNTIME=/caminho/da/biblioteca/onnxruntime \
node src/scripts/calibrate_laya_verification.cjs
```

Não regenerar o corpus para uma execução já iniciada. Cada run fica em diretório próprio; `latest-run.json` indica seu estado e não substitui a consulta ao processo vivo durante a execução. `metadata.json` registra hashes de modelo/runtime/sidecar, hardware e configuração; `predictions.ndjson` preserva respostas e latência por requisição; `development-selection.json` congela os candidatos antes do holdout; `report.json` registra resultados por split, idioma e família. O tempo de preparação é de um **novo processo**, com caches de disco possivelmente quentes, não um cold boot da máquina.

A qualificação desta amostra é limitada a estes gates, perguntas e distribuição de casos. Nenhum resultado dispensa raciocínio independente de efeito/entrega ou concede permissão de executar ações. O aceite amplo permanece em 9.4–9.6 e os gates nativos de distribuição em 10/11.
