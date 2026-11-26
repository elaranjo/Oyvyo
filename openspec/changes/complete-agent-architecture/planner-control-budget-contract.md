# Orçamento do planejador com ferramentas nativas — 3.2 parcial

## Gap reproduzido e corrigido

O caso completo de assistance-goal-context/native-current-long preservava o objetivo2248bytes na revisão, mas não conseguia preencher: o input estava ausente da projeção CURRENT CONTROLS. A captura pública atual confirmou um prompt de exatamente7000bytes com a seção de controles vazia, enquanto texto e campos ainda tinham conteúdo. O passe final de redução percorria índices em ordem reversa e apagava controles antes desses trechos incidentais.

A ordem final agora expressa a prioridade: reduz episódios/estrutura/guidance consultivos e histórico antes de texto/campos, deixando os controles atuais por último. O primeiro passe mantém seus pisos existentes; o segundo conserva a mesma prioridade de alvos atuais. Objetivo, política, metadados de cobertura, reserva nativa e teto7000bytes ficam intactos. Não reduz o conjunto anunciado de ferramentas para fazer a fixture passar, não retorna ao loop legado e não inventa alvos quando o contexto irreduzível não cabe.

O incremento inicial de prioridade passou o cenário inteiro, mas o segundo pedido ainda cortava uma linha secundária no meio de [redacted]. quoted_action_controls passou a considerar o orçamento após escaping, selecionar somente linhas completas e emitir received/included/omitted/rows_partial relativos aos controles recebidos. Cada redução usa esse codificador, inclusive a alocação inicial. Se nem o cabeçalho cabe, retorna a string JSON vazia sob o aviso global de omissão/ausência desconhecida. Referências/linhas omitidas não viram alvos inexistentes nem autorização.

rows_partial descreve a seleção de linhas, sem alegar completude do documento ou de todos os detalhes textuais do controle. Os limites internos anteriores de role20/name64/description48/value32 permanecem e as limitações de captura/projeção continuam aplicáveis. Não se afirma que todo objetivo até16384bytes caiba no planejador de7000bytes, nem que todos os campos/históricos necessários possam ser preservados em qualquer tamanho. Objetivo/contexto irreduzível impossível continua sujeito à suspensão honesta.

## Provas

synthetic-public-requests.json e synthetic-public-observations.json são gravações opt-in de uma página controlada pública, após asserção de ausência do token sintético protegido. Incluem consulta pública e metadados sintéticos de tarefa/página exclusivamente para diagnóstico do teste; são distintos do arquivo de diagnóstico sanitizado do produto, que continua sem consulta, orientação, página, imagem ou segredo brutos. O flag OYVYO_CAPTURE_PLANNER_PROMPTS não ativa gravação geral do produto.

planner_control_budget.v1.json deriva da primeira observação e da reserva nativa completa capturadas no cenário reprovado. A conversão de nós corresponde ao SDK real. Um teste Rust reconstrói a tarefa/observação/reconciliação e reserva exatamente o mesmo texto nativo: reprova com controles vazios antes, passa depois preservando os dois controles públicos, objetivo inteiro e orçamento. Outro teste varre511budgets de2a512bytes com Unicode/aspas/redação, verificando JSON válido, cada linha contígua da fonte, contagens e nenhuma linha duplicada ou cortada. As suítes finais têm539testes Rust(425sidecar+114core),8ignorados; a contagem completa TS é registrada no selo depois da execução.

Três processos finais native-current-1..3 passam com o mesmo objetivo2248bytes, ferramentas nativas integralmente anunciadas, iframe sandbox inacessível e container com scroll. São reais chat/main, Chromium/CDP, executor, SDK, binário Rust e diagnóstico em arquivo. Cada processo faz type → ajuda prematura revisada → orientação → descarte aceito → orientação aplicada → clique de submissão → efeito confirmado → complete. Exatamente replaceText/clickId, uma submissão, uma autorização, sem API token nos pedidos/observações/diagnóstico. As três projeções por sessão têm contagens de linhas coerentes e<=7000bytes; o primeiro processo mede6933/6974/7000bytes. Não é medição de tokens, inferência ou latência real.

Planejador, avaliadores, consentimento e orientação são fixtures. O formulário previne envio de rede e produz recibo no documento. Os processos encerram sidecar/servidor/superfícies e removem seus temporários. Não provam julgamento do Qwen0.5B, painel renderizado, provider cloud ou pacote instalado/assinado.

## Proveniência e limites

native-before e native-captured-before são negativos do binário predecessor; a segunda execução acrescenta a observação pública usada no teste. O teste Rust inicial também é negativo. native-final-1 é intermediário com prioridade corrigida, anterior ao codificador de linhas inteiras: passou a cadeia, mas sua segunda projeção cortou o marcador redigido. main-priority-only.rs preserva sua fonte. Os snapshots do harness distinguem captura inicial, captura de observações e asserções finais de cobertura, sem atribuir hashes atuais ao código anterior.

O gap específico é resolvido em gap-resolution.json; o relatório antigo permanece histórico e não é reescrito.3.2 continua aberta pela auditoria integral de contexto, limites/modelos e demais critérios de virtualização/inacessibilidade, sem promover este caso a fechamento completo ou qualidade. 27/55tarefas,28abertas;16origens implementadas/34parciais/13sem prova;124cenários/63origens,not-attested.

O binário Rust muda; TypeScript de produto e seus compilados ficam iguais. Rehash não renova provas históricas de modelo/browser/release. Somente Qwen0.5B, sem modelo alternativo/download, conta, commit/publicação ou habilitação de fechamento físico padrão.
