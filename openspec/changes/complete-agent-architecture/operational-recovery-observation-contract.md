# Observação dedicada durante recuperação suspensa — 7.4 parcial

## Vínculo e validação comuns

`agent.operational-recovery-observation.v1` negocia a variante recovery de `agent_observe`, mantendo24 operações autoritativas. O binding fechado inclui schema, janela, revisão de objetivo e revisão/digest do claim aceito. Exige ACK; não aceita readback de ferramenta nativa sem despacho. Perfil/aba são os da observação e precisam corresponder à tarefa admitida e ao destino selecionado.

O serviço revalida proprietário suspenso, cancelamento, claim persistente atual, budget preservado e janela/revisão. A geração precisa superar o piso histórico e toda observação já aceita na sessão. Em seguida reutiliza a validação existente de alvos, conteúdo, estrutura/janela de aquisição, campos e limites. Binding incorreto, fonte alterada, perfil/aba/janela incompatíveis, geração antiga e cancelamento de pedido enfileirado recusam a observação antes da aquisição de autoridade.

A resposta dedicada `agent_recovery_observed` devolve binding, geração/fingerprint, horário, quantidade de nós e estado Suspended. O ACK continua sendo de agent_observe, sem ação. O SDK compara binding, claim ainda conhecido, budget/estado, limites e ACK antes de aceitar contexto/eventos. Uma resposta comum não substitui a dedicada. O SDK guarda somente recibos de admissão limitados a32; cancela requests da variante negociada e retira recibos ao encerrar conexão, cancelar tarefa terminal ou liberar perfil normal.

## Evidência nova não libera execução

A observação entra apenas na memória da tarefa. Não grava DOM/URL/campos/imagem no checkpoint e não muda budget. URL ativa/último comando do core continuam vazios, embora o cache de observação mantenha a fonte atual para a reconciliação posterior. Estado/gate seguem suspensos; não há accept_recovery_decision, transição para Planning, aprovação ou inferência nova por essa operação.

O marcador awaiting_effect_observation da ação histórica incerta é preservado: uma observação nova não equivale a verificação do efeito. Os alvos novos continuam sujeitos ao gate, sem reconstruir comandos antigos. Operações comuns continuam bloqueadas; consulta, cancelamento e novas observações dedicadas crescentes permanecem possíveis. O retry da admissão original passa a ser recusado após a primeira observação aceita, pois a fase já avançou.

Após crash, a observação transitória é perdida; o journal conserva o claim/história anteriores. Uma nova decisão/admissão e outro binding serão necessários. Informação removida da tarefa continua marcada; encontrar texto em uma página não supre consentimento ou orientação indispensável do usuário.

## Provas e limites

Três testes Rust adicionais usam uma fonte Authorized sintética e conferem nova geração/ACK suspenso, efeito incerto e gate preservados, budget e registro de disco inalterados; janela/token/revisão/aba/geração incorretos e claim alterado por escritor SQLite independente; ACK obrigatório e cancelamento enfileirado antes de processar. A fonte autorizada é fixture de histórico, sem comando físico de browser.

Quinze testes SDK adicionais conferem binding positivo e retirada de recibo ao cancelar; dez variantes de resposta/binding/estado/contagem/ACK rejeitadas antes de alterar contexto; e ausência de admissão/capacidade, janela incorreta, geração antiga e pré-abort antes do transporte. Metadados negociados devem preservar budget e recuperação independente; observação não pode alterar contadores de inferência. O caminho dedicado congela o snapshot fornecido pelo chamador e compartilha o encoder/validações do caminho comum.

`verify_recovery_observation.cjs` usa SDK/Rust/SQLite/Python reais, restart e consumo anterior não zero de tentativas locais sem modelo carregado. Confere admissão, observação dedicada, ACK de geração nova e permanência em suspensão; registro operacional idêntico após o DOM transitório e sentinel conhecido ausente desse registro. Geração repetida, retry de admissão após avançar a fase e claim alterado por escritor externo são recusados; planejamento segue bloqueado, cancelamento persiste e a tarefa não reaparece no catálogo depois de outro restart. A origem é planning/suspended, sem efeito físico incerto de browser nesse probe.

O roundtrip confirma a variante dedicada dentro das24 operações. As provas não verificam destino/origem em registros Electron, captura real do DOM de uma aba restaurada, modelos reais, UI de decisão ou execução retomada. Cancelamento de pedido já linearizado pode deixar observação transitória em memória até nova captura/cleanup; não se afirma reversão de metadados de todo interleaving. A gate de execução continua fechada.

## Continuação obrigatória

Completar a reconciliação independente de objetivo/efeito histórico e o fornecimento explícito da informação redigida. Só liberar execução depois de contexto/observação/autorizações novos, persistência minimizada e orçamento preservado, sem replay incerto. Ligar catálogo/decisão/admissão/observação ao host/IPC/UI/runtime e validar registros reais de perfil/janela/aba/origem e suas corridas/lifecycle. Preservar todos os gates de journal, qualidade real, assinatura/instalação e desempenho nos três alvos.18/55,37 abertas,124/63,10/40/13 e aceite not-attested; main físico false e rascunhos de planejamento não aplicados.
