# Conferência de fechamento — tarefa 3.1

Texto preservado: “Integrar a representação rica de conteúdo/regiões/controles/AX/layout ao caminho real de runBrowserTask, com proveniência comum; verificar documento completo, estado SPA, controles sem semântica padrão, perfil e aba corretos sem screenshot obrigatório.”

| Critério | Implementação | Prova autoritativa |
| --- | --- | --- |
| Conteúdo/regiões/controles/AX/layout | PageUnderstandingService percorre grafo acessível e retorna snapshot transitório; pageStructureEvidence sanitiza/projeta esquema fechado | root-shadow-frame, ax-unavailable, nested-protected-echo; regiões vinculadas, foco e coordenadas conferidos |
| Caminho real runBrowserTask | deps.pageUnderstanding → captureForAgent → readAgentPage → aquisição/observeTask; main/chat já encaminha o serviço das extensions | runBrowserTask-to-native-observe usa runtime/SDK/Rust reais e ACK efetivo, antes de abortar sem planejamento/sucesso |
| Proveniência comum | lease perfil/aba/documento, janela consistente com alvos, document_sha256/capture_epoch, referências não acionáveis | ACK Rust aceita packet estruturado; scope-change-during-ax e wrong-profile-tab recusam; validação de estrutura e orçamento permanece |
| Documento completo e SPA | texto renderizado de raiz/shadow/frame e fora do viewport; observação nova sem navegação | root-shadow-frame e spa-and-focus; limites globais, profundidade, raízes, nós e inacessibilidade explicitamente testados |
| Semântica fraca | candidato por estilo/handler, fonte e confiança explícitas; sem role inventado ou branch por fixture | div com addEventListener e cursor pointer, sem role/tabindex/tag de botão, presente na própria estrutura aceita pelo Rust |
| Perfil/aba e DOM-first | checagem antes da aquisição e após AX, retarget físico com registry e partições distintas | wrong-profile-tab, physical-profile-tab-retarget, scope-change-during-ax e zero screenshot/raciocínio na observação real |

As provas são de integração/leitura e representam o candidato com hashes do relatório próprio; fixtures não são aprovadas como raciocínio autônomo. Nenhuma ação de navegação/campo é planejada pelo modelo nesse ensaio e nenhuma entrega é declarada. O fechamento desta tarefa não fecha3.2–3.4,5,9 ou o desenho inteiro. A matriz/ground truth de124 cenários e os63 critérios originais permanecem imutáveis; origem7.4 continua parcial. O incremento permite marcar3.1 por seu escopo integral, com validação e limitações em rich-document-graph-contract.md.
