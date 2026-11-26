# Identidade dos nós entre screenshot e admissão do ponteiro — 3.4 parcial

## Contrato

BrowserManager.captureAgentNodeGraph admite uma lease privada de documento/cliente/escopo e lê AGENT_NODE_GRAPH_SOURCE exclusivamente pelo avaliador isolado desse documento. O script associa IDs numéricos a nós com WeakMap privado e percorre filhos, Shadow DOM aberto e documentos de frames acessíveis, retornando somente pares identidade/pai em ordem. Não lê texto, atributos, valores, CSS, rótulos, URLs ou pixels. Até20000 nós; excesso, resposta malformada, transporte/contexto indisponível ou documento/escopo inválido recusam o testemunho, sem fallback ao main world.

AgentNodeGraphs valida pares únicos, raiz e pais anteriores, confere o vínculo antes/depois da leitura e guarda somente digest/cliente/leitor privado. A referência pública é um objeto congelado com kind constante; cópia igual não encontra a lease no WeakMap. Não expõe IDs, digest ou documento ao modelo/protocolo/journal. A árvore não é uma observação semântica nem uma autorização.

O runtime captura o testemunho antes do grounding e exige atualidade antes/depois do screenshot, depois da resposta ou erro do modelo, durante aprovação e antes do despacho. Clone visualmente idêntico, mudança de pai/ordem ou nó novo invalidam o ponto sem inferir origem humana ou falha do modelo. Ausência/limite não significam ausência de alvo: a proposta é descartada para reobservação/investigação limitada pelos orçamentos existentes.

O clique derivado carrega groundingNodeGraph além da revisão de escopo anterior. ActionAgent aceita o metadado somente em coordenadas, com revisão de escopo, e verifica a fonte antes da execução enfileirada e antes/depois da captura de lease do hit. Depois dessa admissão, as guardas privadas já existentes de documento/backend/quad e beforePress continuam obrigatórias. Não substitui o receptor por outro controle nem revalida uma referência copiada como nova autorização.

A lease da árvore é aposentada depois de vincular o hit, antes das animações de clique. O finally do runtime também aposenta todas as referências capturadas, incluindo falha/cancelamento/descarte antes da execução; retirada repetida é idempotente. Assim, o histórico de comando conserva somente o marcador público, sem segurar cliente/documento por meio da lease da árvore. Isso não é uma medição de liberação de heap/renderer ou encerramento de todo processo.

## Provas

26 testes novos:18 do validador/leases (clones/reparent/ordem, cliente/forja, pares inválidos/limite/perda de escopo e aposentadoria sem leitura);4 de runtime (captura/modelo/aprovação/testemunho ausente, texto/estado aparente iguais);3 de ActionAgent (fila/admissão invalidada sem movimento/press e admissão válida com liberação) e1 do handler real de chat, verificando receptor do manager/revisão viva e referência exata. Fixtures existentes declaram o novo testemunho explicitamente; o smoke amplo usa o mesmo coletor e lease de documento no seu host sintético, sem um bypass de produção.

smoke_exact_pointer_hit mantém os14 casos anteriores e acrescenta7: fonte atual; clones idênticos em raiz/Shadow DOM/iframe acessível; reparent para contêiner preexistente; substituição depois de capturar hit e antes de concluir sua admissão; e validação CDP que termina depois de aposentar a lease. Os seis negativos novos exigem zero mousePressed/eventos e o positivo um clique no alvo. BrowserManager/AgentWorld/ActionAgent/HumanInteraction/CDP/Electron são reais, sem modelo/sidecar/main-chat. A referência aposentada não volta a ser válida. Há freeze por execução antes da carga de casos; o primeiro native de20 casos pertence ao candidato anterior à aposentadoria explícita e permanece intermediário.

O smoke amplo usa Qwen/ShowUI/CDP reais, com planner/avaliadores externos e host de fixture. O typecheck inicial detectou os métodos ausentes no contrato estreito de AssistantExecutionDeps; o contrato foi ampliado e o erro foi preservado. Não foi removida a exigência de testemunho de produção para fazer fixtures passarem.

## Limites preservados

Identidade dos nós não comprova estabilidade de geometria, pixels internos de canvas, atributos/valores ou handlers do mesmo nó. O estado textual e as guardas tardias existentes continuam independentes; uma árvore igual não é prova de screenshot atual. Mudança só de layout antes da admissão, conteúdo inacessível de frames/Shadow DOM fechado e atomicidade consulta→evento continuam pendentes. O coletor não inclui nós de documentos inacessíveis; a recusa existente de hit nesses frames não é ampliada silenciosamente para uma promessa de cobertura integral.

O limite limita a representação aceita, não mede tempo máximo nem alocação máxima de toda a travessia/transporte. WeakMap evita retenção forte dos nós, mas não comprova estabilidade de memória em sessão prolongada. 3.4/4.7/7.1 e os gates integrais de privacidade, contexto, verificação, UI/recuperação, qualidade real e distribuição/desempenho continuam abertos.

24/55 concluídas,31 abertas;124 cenários/63 origens;13 implementadas/37 parciais/13 sem prova;not-attested. Modelos, contexto, flags, quotas de ação/planejamento e critérios normativos preservados. Sem conta, download, commit ou publicação.

Na revisão da entrada real foi detectado que o adaptador do chat não encaminhava getAgentScopeRevision. Agora encaminha revisão viva e captura/validação/liberação da árvore, conservando o receptor BrowserManager. O teste do handler confirma a mudança de revisão4→6 e o mesmo objeto de referência até liberação. A fixture anterior de imagem negada declara sua revisão explicitamente. Isso corrige a integração; não é prova de grounding com modelo real pela UI completa.

Nos clones nativos, a página também instala um store falso com a mesma chave Symbol no main world antes da substituição. O testemunho isolado continua detectando a mudança. A fixture inicial do teste de chat não tinha disconnect/scheduleCursorDismissal e falhou no cleanup; corrigida mantendo o teste do encaminhamento exato. Logs intermediários preservados.

Aposentadoria também invalida consultas em voo: isCurrent confere a mesma entrada do WeakMap depois do await da leitura. Um teste com resposta controlada e um caso nativo com readback CDP confirmam false mesmo com árvore idêntica após retire. Os smokes de20 casos anteriores permanecem intermediários; o final tem21 casos. A resposta tardia não ressuscita a referência.
