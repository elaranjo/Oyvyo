# Grafo DOM rico no caminho de tarefa — fechamento de 3.1

## Lacunas corrigidas

PageUnderstandingService coletava regiões/blocos/controles somente no documento raiz, enquanto TASK_OBSERVATION e os alvos já acompanhavam raízes abertas/documentos filhos. Também omitia controles sem seletor semântico padrão que só apresentavam cursor pointer ou handler de clique. Isso produzia representações divergentes do mesmo documento, embora a captura continuasse marcada como parcial.

A extração agora percorre o documento raiz, Shadow DOM aberto e iframes acessíveis, agregando texto renderizado inclusive fora do viewport, regiões, blocos, controles, estados e layout. Índices de região são remapeados ao conjunto global; rects dos filhos incorporam bordas/offsets de frames até o viewport superior. O foco é resolvido uma vez a partir do documento superior, não inferido de activeElement lembrado por um iframe inativo. AX permanece no frame admitido, com ausência explícita quando indisponível; regiões e controles DOM não fabricam nós AX.

Sinais estruturais de handler/cursor acrescentam candidatos sem inventar role ou intenção: confiança0.55 para controles sem semântica explícita, fontes style/behavior, sem exceção por site/widget/rótulo. Cursor herdado não promove cada descendente a controle novo. A representação rica continua somente leitura; seus UUIDs não substituem alvos executáveis ou autorização Rust.

## Limites e coerência

São compartilhados por todo o grafo os limites de texto/regiões/blocos/controles configurados; na tarefa, texto respeita o menor entre a configuração e16000 caracteres, em vez de aumentar uma configuração menor. A varredura usa orçamento global de20000 nós e48 raízes e profundidade configurada. Fontes que excedem orçamento, entradas ou texto ficam parciais; documentos inacessíveis e frames com transform/zoom próprio ou herdado são declarados, sem inventar conteúdo ou geometria. Esses são limites defensivos de coleta, não budgets de desempenho medidos. querySelectorAll/innerText/AX ainda podem ter custo transitório anterior ao recorte: não há prova de RSS/latência por este contrato.

captureForAgent conserva as checagens de perfil/aba, lease privada de cliente/documento, AX e checagem final; não escreve o cache bruto compartilhado. O runtime real mantém a janela TASK_OBSERVATION antes/depois e a aquisição conjunta dos alvos. Sanitização de campos/ecos precede pageStructureEvidence e o transporte. Nenhum wire novo: agent.page-structure.v1 continua com esquema fechado, fontes/confianças e referências de leitura sob document_sha256/capture_epoch da observação. Mudança de scope durante AX, inclusive A→B→A, rejeita a captura antiga.

## Provas do candidato

smoke_rich_document_graph.cjs usa Electron/Chromium/BrowserManager/AgentWorld/PageUnderstandingService reais e servidor HTTP local descartável.15 casos:

1. Documento raiz, Shadow DOM e iframe acessível com regiões/blocos associados, foco profundo único, layout superior e candidato estrutural de role ausente/confiança0.55. Inclui parágrafo fora do viewport sem scroll.
2. SPA altera conteúdo em shadow sem mudar URL; observação nova e foco lembrado do iframe não é reutilizado.
3. Campo protegido e eco em shadow ficam apenas na captura bruta transitória; sanitização remove o canário antes da estrutura e bloqueia imagem.
4. runBrowserTask real adquire essa página, estrutura e alvos; SDK e binário Rust reais aceitam a observação com janela consistente, scope correto e texto profundo na própria content.structure. O harness interrompe após o ACK, antes de planejamento: zero raciocínio/screenshot, resultado sem sucesso. Não é conclusão do pedido de navegação.
5. Perfil/aba solicitados incorretos recusam sem cache.
6. Duas BrowserWindows em sessões/partições distintas, vinculadas pelo WindowContextRegistry real: após retarget, scope antigo é recusado; scope novo lê só seu documento; retarget ao original restaura o perfil correto.
7. AX indisponível preserva DOM e não fabrica árvore.
8. Troca/restauração de perfil durante a resposta AX recusa a captura e não publica cache.
9. Budgets globais de texto/entradas são obedecidos e declarados.
10. Profundidade limita subdocumentos explicitamente.
11. Quantidade de raízes é limitada explicitamente.
12. Frame opaco/sandbox é declarado inacessível sem conteúdo inventado.
13. Transform no iframe é declarado sem geometria inventada.
14. Transform herdado de ancestral tem o mesmo tratamento.
15. Orçamento de nós declara o recorte sem apresentar controle posterior como ausência comprovada.

Execuções fonte/compilada têm hashes próprios e usam o mesmo binário Rust. A primeira execução histórica de11 casos antecede o teste runtime/perfil físico; outra falhou por consultar outcome.completed no harness em vez de outcome.success. Script/log preservados; o oráculo correto confere success=false e o ACK nativo efetivo. Uma execução intermediária passou14 casos. Só native-verified/native-compiled correspondem ao conjunto final de15.

Dois testes unitários novos impedem aquisição quando desativada ou para aba errada; regressões existentes cobrem scoping/AX/referências. O relatório docs/evidence/complete-agent-architecture/rich-document-graph/validation.json registra os checks efetivamente executados e hashes. Nenhum provider/modelo real é usado na prova de observação; o smoke amplo separado continua com Qwen/ShowUI reais e planejador/avaliadores externos de fixture.

## Limite do fechamento

3.1 fecha integração e representação corrente no caminho real runBrowserTask, com documento controlado completo acessível, SPA, controles estruturalmente fracos, perfil/aba e ausência de screenshot obrigatório. Não é afirmação de completude ilimitada de qualquer página: a spec exige parcialidade explícita, e orçamentos/inacessibilidade continuam informados.3.2 permanece para seleção contextual/lookup e restante de sua matriz;3.3/3.4 para capturas/alvos/dispatch;5/9 para qualidade/entrega real, incluindo equivalência holdout sem semântica padrão. A origem agent-proactive-task-completion:7.4 continua parcial pelos critérios mais amplos. Não prova chat/UI completos, todos os closed roots/OOPIF/virtualização, performance ou instalação nos três alvos. Nenhum critério ou ground truth foi reduzido;124 cenários/63 origens e12/38/13 preservados, aceite not-attested.
