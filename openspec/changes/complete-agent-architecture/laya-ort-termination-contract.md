# Término cooperativo da chamada ONNX Laya — 4.7 parcial

LayaModel usa Session::run_with_options com RunOptions novo para cada chamada. RunControl registra um callback privado de término ligado exclusivamente a essas opções. Cancelamento, deadline ou shutdown da espera solicita RunOptions::terminate(); a lease do worker continua ocupada até a execução realmente retornar. Nenhuma nova thread de monitoramento é criada por chamada de produção. A capability laya.cooperative-termination.v1 identifica esse suporte, sem prometer interrupção instantânea de qualquer kernel/provider.

## Propriedade e corridas

Aposentadoria anterior ao registro impede entrar no run; posterior ao registro sinaliza somente o RunOptions daquela operação. Callback é clonado sob mutex curto e a API nativa é chamada fora do lock. Aposentadoria é idempotente. Um guard remove o registro ao sair da chamada, incluindo erro; a identidade Arc impede que limpeza antiga retire outro registro. RunOptions não seleciona nem compartilha outputs pré-alocados. Sessão/pesos permanecem residentes; chamada seguinte recebe opções novas, sem unterminate que pudesse reativar trabalho antigo.

Falha de solicitação de término fica com diagnóstico fechado e mantém o slot ocupado. A devolução de terminate significa pedido cooperativo aceito, não prova de que o worker terminou. O limite anterior30s/poll20ms, canal1 e descarte de resultado tardio permanecem. A implementação utiliza a API da dependência já fixada ort2.0.0-rc.15/api-30 e runtime ONNX1.30.0 staged; versões e pesos não foram trocados. ort-api-source.json registra a fonte primária local consultada e seu hash.

## Evidência direta e integração

Quatro testes Rust novos verificam pedido único por operação, aposentadoria antes do registro, limpeza de operação concluída/ausência de efeito sobre outra e falha de término sem liberar lease. Os testes existentes continuam exercitando deadline/cancelamento/fila/retorno tardio. A suíte padrão final tem558passagens e9ignorados. O novo teste ONNX requer bundle instalado e fica explicitamente fora da suíte padrão; neste incremento ele é executado separadamente em três processos nativos, não contado como ignorado satisfeito por mero build.

O teste native_run_termination_releases_the_call_and_reuses_the_same_session carrega o bundle pinado real, prepara lote público de8questões e registra testemunho imediatamente antes da chamada nativa. Outra thread de teste solicita término após25ms. O resultado obrigatório é erro da chamada ORT contendo terminate, não uma resposta ou apenas o erro de guarda antes do run. Após retornar, exige registro removido e nova decisão válida no mesmo objeto LayaModel/Session com opções novas. O testemunho é cfg(test); não inspeciona o passo interno de um kernel nem muda o cálculo de produção.

O primeiro ensaio sem otimização passou em78,72s; a tentativa posterior de sample encontrou o processo já terminado, conforme o mesmo handle confirmado terminal. Esse sample não é prova de CPU/fase ou falha. As três rodadas finais usam binário de teste otimizado, congelado antes de cada execução, RUST_MIN_STACK=16777216 e mesmo source/runtime/pesos. Seu sucesso é registrado por verify_laya_native_ort_termination.cjs. Não é benchmark ou aceite de pacote instalado.

Três processos SDK/Rust/ONNX reais adicionais conferem abort sem aceitar resultado tardio, status utilizável, reutilização somente depois do retorno do worker e shutdown normal. Diferentemente do guard anterior, busy pode já ter terminado quando o próximo pedido chega; o teste aceita retorno normal da mesma sessão ou recusa busy enquanto ela ainda estiver ocupada. Não toma ACK como conclusão nativa. A prova direta do erro ORT fica no teste Rust, não é inventada a partir da latência do SDK. O ponto de entrada verify_laya_bounded_cancellation.cjs preserva seu nome de variável de saída e encaminha ao novo verificador; uma execução atual desse alias também passa. Seu produtor antigo foi preservado em bounded-verifier-before.cjs.

Três processos Electron/preload/IPC/registry/SDK/Rust/Qwen reais repetem as quatro transições de residência Laya. São golden públicas e shell/wiring controlados, sem holdout/qualidade/UI principal. A regressão main/chat usa planner/reviewer/orientação/consentimento controlados e flags de renderer oculto disable-backgrounding-occluded-windows,disable-renderer-backgrounding,disable-background-timer-throttling. Pins dos cinco artefatos e biblioteca são conferidos; não há pedido de download ou mudança de modelo.

## Estado e limites

O erro ORT e reutilização da sessão comprovam cooperação no grafo/runtime/host exercitados. Não se afirma kill de thread, prazo absoluto de kernel, cancelamento de toda operação de I/O, comportamento de outros providers/plataformas ou liberação de toda arena/RSS. Se o backend não cooperar, a posse limitada continua até retorno ou encerramento do processo, com resposta ao chamador já aposentada. Matriz integral de recursos/buffers/workers, sessão prolongada e Windows permanece em4.7/10.

30/55,25abertas;18implementadas/32parciais/13sem prova;124cenários/63origens;not-attested. Nenhum checkbox/origem promovido. O novo binário exige suas próprias provas, sem renovar evidências históricas por rehash. SomenteQwen0.5B, sem download alternativo/conta/cloud/assinatura/publicação/commit.
