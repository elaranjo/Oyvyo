# Observação nativa independente — 8.2 parcial

## Contrato e autoridade

`agent.native-tool-observation.v1` acrescenta `native_tool` opcional a `agent_observe`, sem nova operação nem mudança do protocolo v2/19 operações. O pacote fechado v1 contém o escopo **anterior** integral, action ID, digest canônico do comando e um estado tipado: zoom atual/default; resultado Chromium find com request ID, contagem, ordinal e finalUpdate; ou indisponibilidade com motivo fechado. Nenhum campo admite consulta, texto de página, URL ou caminho de arquivo.

O despacho autorizado existente registra a autoridade de leitura na mesma tarefa. O produtor aceita o pacote somente depois do recibo operacional, em geração posterior, com tarefa/perfil/janela/aba/revisão/geração/fingerprint/ação/digest correspondentes e estado compatível com a ferramenta. Observação inválida não avança a geração. A nova evidência participa do fingerprint da observação; ausência do pacote preserva o hash anterior. O recibo devolve seu digest separado. Vetores compartilhados Rust/TS incluem números inteiros, Unicode e indisponibilidade; material de repetição exclui IDs operacionais e gerações.

O SDK confere o digest devolvido antes de promover ACK/eventos/cache. A correlação armazenada contém somente metadados; uma observação sem pacote, mudança de objetivo, cancelamento ou encerramento invalida a correlação aplicável. Evidências nativas em efeito/conclusão exigem capacidade negociada e correlação atual. Validadores legados continuam recusando essa fonte sem contexto nativo explícito.

## Readback do serviço

`NativeToolReadbackStore` mantém um registro volátil por WebContents físico. O executor registra comando/documento depois da admissão Rust e antes de chamar o serviço compartilhado. A leitura posterior usa o getter atual de zoom ou eventos reais `found-in-page`, nunca o fator do recibo. Exige o mesmo documento/grafo, escopo e serviço; verifica novamente após coletar. Para find, exige também epoch de mutação inalterado, sessão/query de propriedade da tarefa e request ID correspondente, incluindo zero. Uma sessão substituída ou resultado de requisição posterior invalida o registro.

Leitura de documento tem prazo/abort; espera do resultado final find é limitada. Zoom pode ser observado após alteração de layout, desde que o documento/grafo sejam os mesmos e a coleta permaneça estável. Sem testemunho de documento, a leitura é indisponível. A API de parar busca não oferece estado independente suficiente: retorna `not_observable`, sem converter chamada void em confirmação de que a UI foi limpa.

## Efeito e entrega

Uma avaliação independente continua obrigatória. Para confirmar efeito nativo sem evidência visual válida, Rust exige citação da observação nativa atual e estado suficiente: fator solicitado para zoom_set, default atual para reset, getter atual para zoom_get ou resultado final de find/find_next. Contagem zero é um resultado legítimo de busca; não significa que outro objetivo foi atendido. Page quote e recibo operacional não bastam.

A conclusão sem citação textual de página pode citar a evidência nativa atual, mas somente depois de efeito confirmado separadamente e de readback suficiente para a ação correspondente. Estado alterado, pacote ausente/indisponível ou citação de outra ação não permitem concluir por esse caminho. Essas guardas verificam a proveniência e a compatibilidade com a operação; o julgamento semântico do objetivo continua sendo responsabilidade do avaliador. A memória de experiências permanece com validação legada estrita; esse incremento não prova aprendizado de episódios nativos nem fecha 7.2.

## Prova e limites

`src/scripts/smoke_native_tool_observation.cjs` executa SDK compilado, Rust release e Electron reais em userData temporário. O testemunho usa `TASK_OBSERVATION` no isolated world 975 do harness. As nove variantes cobrem zoom correto, fator alterado após recibo, reload, find com dois/zero resultados, mutação DOM, find_next, sessão find substituída e stop não observável. A prova inclui rejeição de conclusão antes do efeito, digest incorreto e conclusão apoiada somente em page quote. Não escreve clipboard, não exporta arquivos e não abre diálogos OS.

Planner, avaliador e registro de abas são fixtures. O harness não entra por chat, não exerce a orquestração de `runBrowserTask`, não prova qualidade de modelo real, pacote instalado ou outros SO. Relatórios anteriores permanecem imutáveis; o snapshot anterior é copiado somente depois de conferir seu hash contra o último relatório.

## Retomada

Integrar descoberta/execução/readback ao contexto e ciclo reais de chat/runtime, schemas e prompts dos avaliadores e eventos/UI; passar o testemunho da observação isolada real e não expor ferramentas que o runtime ainda não consegue executar/verificar. Completar abas/transição de escopo, arquivo/PDF/clipboard/share, finalidade/destino/consentimento OS e entrega verificável. Preservar incerteza de find_stop até existir observação independente adequada. 8.2 e 2.6 permanecem abertas, assim como as demais tarefas. Progresso mantido: 18/55; origens 10 implementadas/40 parciais/13 sem prova; aceite `not-attested`.
