# Espera e admissão limitadas do Laya — 4.7 parcial

O serviço permanente conserva a sessão ONNX instalada e agora distingue o interesse do chamador da conclusão real do worker. LayaService usa sync_channel(1) e uma lease de single-flight: nenhuma segunda inferência entra enquanto a anterior permanece em execução, mesmo após timeout/cancelamento do chamador. Envio é try_send, sem bloquear o controle em fila cheia. Falha ao preparar a fila é explícita.

laya_request::wait limita a espera de decisão a30s, em intervalos de até20ms, verificando a flag da requisição e a de shutdown antes/depois de receber, inclusive se o canal for fechado. Expiração/cancelamento marca a operação abandonada e descarta resultado tardio; não libera o slot do worker. A lease sai somente quando o comando é descartado ou o worker realmente retorna. Não há thread nova por tentativa, repetição automática ou substituição de modelo.

## Contrato SDK e controle

A capability laya.request-cancellation.v1 identifica a implementação. O reader registra LayaDecide na tabela de cancelamentos antes do despacho serial; cancel mira somente request ID exato e shutdown invalida todas as esperas registradas. Requisição já cancelada não chega ao worker.

RustLayaDecisionClient encaminha o AbortSignal sem serializá-lo. RustSidecarClient exige a capability se há sinal e usa o caminho de interrupção correlacionada: resposta terminal ou ACK exato encerram a espera do chamador; ACK ausente/estrangeiro/com eventos não vira confirmação. Famílias laya_decision/laya_failed são reconhecidas somente para a operação Laya, sem promover conteúdo/eventos de uma resposta cancelada. Identidade TimeoutError e mensagem fechada são preservadas sem expor texto do motivo fornecido pelo chamador.

## Provas e causalidade

Nove testes Rust novos cobrem prazo, cancelamento/shutdown com resposta já disponível, canal encerrado, slot retido, resultado tardio, fila cheia, pre-cancelamento e correlação do reader sem afetar trabalho alheio. Worker retido é controlado nesses testes, sem ONNX simulado se apresentar como inferência real. Prazo é exercitado com orçamento curto no helper;30s é a constante do caminho de produção. Não se promete que todo syscall/kernel possa ser interrompido.

Sete testes TS novos ampliam a matriz SDK/adapter. A primeira versão não reconhecia a família terminal Laya no caminho interrompido: o run com5falhas foi preservado e corrigido;989 testes SDK/client passam depois. Um negativo adicional reproduziu a perda da identidade TimeoutError, corrigida antes do compilado final. A suíte Rust inicialmente teve duas falhas ENOENT em fixtures de verificação com nome baseado só em relógio/PID. Um contador atômico torna seus caminhos distintos; a alteração é exclusiva do helper de teste, não do downloader de produto. A suíte completa final tem554passagens/8ignorados, sem converter os ignorados em prova nativa.

verify_laya_bounded_cancellation.cjs usa SDK/Rust e Laya ONNX instalado real. Após golden pública, cancela uma decisão, exige retorno do chamador e status utilizável, observa recusa busy enquanto o worker ONNX anterior permanece ocupado e confirma reutilização da mesma sessão após a conclusão. Também solicita shutdown com uma chamada pendente e exige exit0/sem sinal/sem kill de fallback. Não injeta kernel ONNX permanentemente travado nem afirma interromper o kernel. São três rodadas finais com pins verificados antes/depois, proxy de rejeição, zero pedido de download e dados públicos conhecidos.

Três rodadas atuais de verify_laya_panel_residency.cjs repetem quatro transições com ONNX real e Qwen0.5B real no novo binário. O produtor histórico contava o alias model_download; esta validação também confere explicitamente model_download_start na lista completa de operações, sem alterar arquivos históricos. A regressão main/chat/Chromium/SDK/Rust usa planner/reviewer/orientação/consentimento controlados e flags de fixture oculta disable-backgrounding-occluded-windows,disable-renderer-backgrounding,disable-background-timer-throttling. Não é aceite semântico de modelos reais/UI principal.

Uma execução nativa intermediária passou antes de priorizar a aposentadoria também no canal encerrado; seu produtor/helper originais são preservados e ela não integra as três rodadas finais. O binário foi reconstruído depois; validation.json vincula apenas os produtores finais ao candidato atual. Não há atribuição da evidência anterior a esse binário.

## Estado e limites

Foi implementada a guarda de prazo/admissão/cancelamento do chamador que faltava ao serviço Laya. Um kernel retido conserva um único slot e pode deixar o Laya indisponível até retornar ou o processo terminar; o runtime informa busy/falha e não inventa conclusão. Não há aqui contenção de kernel por subprocesso ou interrupção nativa ORT. Matriz integral de buffers/workers/recursos, perfis/força/sessão prolongada e Windows continua em4.7/10. Residência e respostas de golden conhecidas não promovem Laya/ShowUI/Qwen a avaliador de pixels, nem aprovam qualidade/holdout.

30/55,25abertas;18implementadas/32parciais/13sem prova;124cenários/63origens;not-attested. Nenhum checkbox/origem promovido. SomenteQwen0.5B, sem download alternativo/conta/cloud/assinatura/publicação/commit. Inventário atualizado não renova provas históricas.
