# Seleção explícita de tarefas salvas na UI — 7.4/8.3 parciais

## Catálogo no painel e decisão do usuário

OperationalRecovery é montado no ChatPanel existente com profileKey (perfil/partição) e agentBusy. Mostra o objetivo minimizado das tarefas recuperáveis do catálogo do perfil e um botão por tarefa. Renderização, montagem, foco, refresh e término de busy apenas consultam o catálogo; nunca admitem tarefa nem executam replay. A retomada depende de um clique e envia somente taskId/revision/recordSha256 ao endpoint já existente; o host ainda recarrega o catálogo e adquire uma lease física nova. O destino recebido pela listagem continua consultivo.

Tarefas com informação indispensável removida ou dono ativo têm botão desabilitado e motivo textual. Nenhum destino físico elegível, chat ocupado, API ausente ou pedido em andamento também desabilita o botão. A aparência diferencia controles desabilitados. A UI não reintroduz dados, troca orçamento, reutiliza consentimento ou resolve posse incerta por conta própria. A reentrada segura de informação ainda está indisponível e isso é dito explicitamente.

A resposta success de resumeOperationalRecoveryTask indica atendimento do pedido, não entrega completa da tarefa. A mensagem orienta conferir a conversa e não transforma esse recibo em confirmação de conclusão. Suspensão/falha do runtime conserva o feedback existente no chat; o resultado durável ainda aguarda seu protocolo de confirmação/aposentadoria. A UI não grava terminal checkpoint, não remove o registro ao mostrar a lista e não autoriza fechamento físico.

## Escopo, assincronia e apresentação

A chave perfil/partição da resposta deve corresponder à chave atual; metadados anteriores ficam ocultos já no render, antes do próximo efeito. Época do componente e sequência de consulta descartam respostas tardias ou fora de ordem. Desmontagem retira o listener de foco e invalida resultados pendentes. Pedidos duplicados são barrados sincronamente pela reserva em memória do evento, sem depender apenas do próximo render de disabled.

Durante troca de perfil, um pedido antigo não pode escrever aviso/lista do novo perfil. Enquanto esse pedido continua em voo, novos botões ficam conservadoramente indisponíveis; os controles do host também continuam a rejeitar concorrência. O finally limpa somente o objeto de pedido original. Nenhuma tarefa ou objetivo é guardado em localStorage.

Erro de catálogo/escopo não vira uma lista vazia de sucesso: mostra alerta e refresh. Contexto privado retorna private_context na fronteira de perfil existente, sem consulta ao journal normal, e a seção não aparece. As strings novas têm traduções en/pt-BR, títulos e alert/status acessíveis; objetivo é conteúdo React textual, sem HTML interpretado. O layout reaproveita os estilos do painel e foi inspecionado visualmente nas capturas do componente e do app real.

## Prova renderizada e limites

smoke_operational_recovery_ui.cjs monta React/I18n/OperationalRecovery reais numa shell de componente com preload sandboxed e IPC de produção. Usa lease/registros/sessão Electron, chat/runBrowserTask, DOM/CDP, SDK/Rust/SQLite e restart reais; planner/reasoning, páginas públicas e registro inicial são fixtures controladas. Exercita en/pt-BR, render sem admissão, missing input, busy e destino ausente, erro visível, resposta atrasada após troca de chave de perfil, clique duplicado com uma admissão, recuperação completa sem replay com orçamento não zero, dono ativo desabilitado, falha de avaliação que libera o recibo original sem cancelar o journal e contexto privado sem consulta normal. Inspeciona o registro e sua recuperabilidade após restart; sucesso do pedido não é apresentado como conclusão.

smoke_recovery_ui_main.cjs inicia o bootstrap/main/React/preload reais do checkout em userData isolado. Um processo SDK/Rust separado semeia um checkpoint de planning minimizado e encerra; o sidecar do main lê esse registro sem reiniciar. O teste abre uma aba local e o painel pela UI existente, confere objetivo/botão visíveis, destino válido e catálogo inalterado/sem dono. Abre/fecha/limpa/reabre duas sessões privadas e confere ausência da lista normal, isolamento e shutdown do mesmo sidecar. Essa prova confirma a composição no ChatPanel real; não executa a tarefa recuperada pelo main nem avalia inferência.

Capturas normal-ui.png e main-ui.png, logs e manifest em docs/evidence/complete-agent-architecture/operational-recovery-ui/. A captura CDP do main mostra o renderer; ela não demonstra o conteúdo renderizado pela WebContentsView nativa. Cliques são automatizados nos controles reais, não uso humano/manual. O teste de componente não substitui o bootstrap do app, e o teste do bootstrap não substitui o executor com modelos reais.

## Trabalho obrigatório restante

Completar reentrada segura de informação removida, evidências visuais/nativas vinculadas, reconciliação de admissão/commit sem ACK e handoff interrompido, entrega/ACK terminal durável e estados correspondentes. Todas as demais fases de UI/eventos/trilha, journal/ledger/lifecycle/cancelamento/quit/concorrência, modelos/holdout e distribuição/desempenho continuam exigidas. Não há fechamento de 7.4/8.3 ou aceite de modelo/release por esta UI. Permanecem18/55 tarefas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested; main físico false. Revisão de planejamento continua pendente e não foi aplicada.
