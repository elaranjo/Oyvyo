# Identidade de pixels no gate de repetição — incremento de 6.1

## Integridade do transporte e identidade visual são distintas

O envelope agent.recovery-image.v1 mantém image_base64 e image_sha256. O hash do arquivo continua conferindo os bytes originais enviados ao modelo autorizado. Depois das guardas existentes de escopo/revisão/geração/fingerprint, motivo nativo de recuperação, capacidade, consentimento e orçamento, o Rust decodifica o PNG e calcula uma segunda identidade interna para o histórico de repetição. Nenhum campo ou operação de protocolo foi acrescentado.

O histórico recebe o digest dos pixels decodificados, não o digest do arquivo. Metadados de texto, compressão, filtros e layouts de cor equivalentes não criam outra tentativa. Paleta/tRNS e grayscale sub-byte são expandidos; grayscale/RGB e alpha ausente são representados em RGBA de 16 bits por canal, com escala exata dos canais de 8 bits e preservação dos canais nativos de 16 bits. RGB sob alpha zero é zerado para não tratar conteúdo completamente invisível como novidade. Dimensões e domínio versionado participam do digest. O buffer RGBA canônico não é materializado: o hash recebe os canais por pixel.

Reutilizar pixels já usados em outra codificação continua bloqueado. Retirar o frame também não apaga uma tentativa anterior. Pixels novos podem acrescentar informação que o DOM não fornecia, mas não são confirmação de efeito, progresso ou causalidade. Comparação exata de amostras não aplica gestão de cor nem comprova equivalência perceptual entre perfis; não reconhece relevância de relógios, animações ou outras diferenças para o objetivo. Essas decisões continuam precisando de avaliação fundamentada.

## Decodificação limitada antes de inferência

png está fixado em 0.18.1, com versões/checksums transitivos no Cargo.lock. O decoder usa EXPAND, preservando 16 bits; sua documentação descreve [as transformações](https://docs.rs/png/0.18.1/png/struct.Transformations.html) e o [limite interno de alocação](https://docs.rs/png/0.18.1/png/struct.Decoder.html). O limite da biblioteca é de melhor esforço e não inclui o buffer fornecido pelo chamador.

O serviço conserva o teto de bytes codificados e dimensões da tarefa. Confere framing completo, primeiro IHDR, presença de IDAT e IEND final sem dados posteriores; rejeita chunks de animação. A biblioteca decodifica o frame, verifica seus dados/checksums e finaliza a leitura. Imagem truncada, pixels corrompidos, dimensões incompatíveis, layout não suportado ou impossibilidade de alocação são recusados antes de enviar o frame à inferência.

Há orçamento interno de decoder de 64 MiB e um teto separado de 64 MiB para o buffer de saída, conferido antes da alocação. São dois limites distintos, não uma medição nem um teto global de RSS. As dimensões máximas da tarefa continuam mais restritivas para capturas usuais. Cancelamento é conferido antes da decodificação, após leitura e durante o hashing; não se promete interrupção instantânea dentro da chamada síncrona de descompressão. Os gates de recursos/latência/cancelamento de 4.7/10.x continuam abertos.

A imagem continua transitória no pedido. O histórico armazena somente o digest, sem pixels/base64, e não o exporta em telemetria. O modelo recebe o PNG original, não uma imagem reescrita pelo decoder. Falha/cancelamento de validação não cria tentativa, despacho ou efeito; cancelamento permanece distinto de imagem inválida.

## Provas e fronteiras

Testes verificam recodificação/metadados, equivalência RGB/RGBA/grayscale/paleta/sub-byte/16 bits, mudança real de amostra/dimensão, conteúdo oculto em alpha zero, corrupção, truncamento, dados posteriores, animação, dimensões excedidas e cancelamento já sinalizado. O serviço com provider HTTP sintético aceita o PNG original autorizado e grava no gate sua identidade decodificada, distinta do hash de transporte.

A fixture positiva antiga de 1×1 tinha CRC inválido em IDAT. Seu CRC foi corrigido sem alterar os pixels; o original permanece em teste negativo. Foram corrigidas também as fixtures positivas de protocolo/SDK/runtime. Não se desativou a verificação de checksum para manter testes verdes.

O smoke pode exportar, com flag explícita e criação exclusiva/mode 0600, uma captura de sua página loopback sintética para um teste Rust de recodificação. A execução padrão desse teste usa imagem gerada; somente o comando com OYVYO_PIXEL_FRAME_FIXTURE_PATH e arquivo comprovado sustenta a prova de pixels Chromium. Essa prova não é transporte integral de recuperação pelo chat, julgamento de modelo real, aceite instalado/assinado ou validação de todas as plataformas.

6.1 permanece aberta para novidade visual semanticamente relevante, equivalência integral e justificativas verificáveis. Não foram reduzidos os cenários congelados nem fechados critérios amplos de diagnóstico, assistência, qualidade ou distribuição.

Estado posterior: o mecanismo de 6.1 foi concluído com a revisão visual v2. Consulte `repetition-gate-closure-review.md`; as limitações de qualidade real e distribuição acima continuam nos gates próprios.
