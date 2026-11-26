## Why

A consolidação estrutural entregue em `e312355` removeu o legado, mas o desenho agêntico ainda tem implementação parcial e critérios de aceitação distribuídos. Esta change é a fila única para completar e comprovar esse desenho, preservando o trabalho entregue e distinguindo integração local de capacidade aceita em produção.

## What Changes

- Incorporar os critérios restantes de `rust-agent-sidecar-architecture`, `unify-agent-verification-and-recovery` e `agent-proactive-task-completion`, com um proprietário por tarefa e rastreabilidade das origens.
- Completar observar → planejar → autorizar → executar → verificar efeito → reconciliar entrega → continuar/recuperar/assistência elegível/suspender, mantendo estado e transições sob autoridade Rust.
- Completar fronteiras de dados, consentimento contextual e proteção contra instruções de conteúdo não confiável nos caminhos de navegação, formulário, imagem, clipboard, arquivo e compartilhamento.
- Integrar observação DOM/acessibilidade/CDP, consulta contextual adicional, alvos atuais e visão sob demanda, com limitações explícitas.
- Completar adaptadores e seleção por capacidade efetiva, avaliações independentes, entrega de respostas/sínteses, intervenção humana, memória verificada e recuperação durável sem replay incerto.
- Integrar ferramentas nativas autorizadas, eventos/UI e trilha sanitizada à entrada real de chat, preservando isolamento normal/privado e concorrência.
- Comprovar qualidade com modelos reais, desempenho e runtimes empacotados, assinados e instalados em macOS arm64, Windows x64 e Linux x64; bloquear aceite enquanto faltar prova obrigatória.

## Decisões e limites preservados

DOM/acessibilidade/CDP são a primeira fonte: vision-first apresentou demora e erros recorrentes. Visão entra sob demanda. Preservar Qwen2.5-0.5B e ShowUI-2B; Laya permanece residente quando instalado, independente do painel. Instalação ausente não representa capacidade disponível.

A limpeza aprovada pertence à baseline: retirar legado e dependências sem consumidores necessários, separar helpers ainda usados, aposentar orquestração antiga, remover a promessa de memória semântica/vetorial não implementada, nomear corretamente o roteamento heurístico e descartar benchmarks simulados como evidência de desempenho real. Não repetir remoções entregues. A tarefa11.1 reconciliou as filas históricas e as specs principais com evidência; transferência não significa implementação.

O escopo é o desenho agêntico. Não inclui trocar Electron/modelos, criar multiagentes ou banco vetorial, redesenhar a UI, comprar credenciais/certificados nem publicar automaticamente. Isolamento, lifecycle e gates existentes são pré-requisitos compartilhados.

## Estado e execução

A fila única mantém **33/55 tarefas concluídas e 22 abertas**, nove deltas, **124 cenários** e **63 critérios de origem**. A auditoria registra **20 origens implementadas, 30 parciais e 13 sem prova**; o aceite permanece **not-attested**. Essas unidades não representam porcentagem de produto pronto. Preservar IDs e critérios normativos; checkboxes avançam com prova de conclusão, não por transferência.

Já existem contratos e integrações de recuperação 6.1–6.5, ferramentas 8.1, busca/zoom, criação/ativação/fechamento de abas e transições de escopo. A rota terminal opt-in já inclui finalizador, journal/worker, publicação/inbox e continuação explícita na sessão. O fechamento físico padrão segue desabilitado no main (`terminalWindowCloseEnabled: false`); não reconstruir essas peças iniciais como ausentes, nem habilitar a capacidade com base somente em fixtures.

A recuperação possui incrementos de journal, UI, chat/runtime, observação e avaliações. A tarefa7.4 foi concluída conforme `recovery-restart-closure-review.md`, com decisão explícita, contexto atual, orçamento preservado e ausência de replay. Seus contratos delimitam provas com fixtures; restam intervenção em sessão7.1 e E2E adversarial9.3; estados de UI8.3 concluídos conforme `agent-ui-state-matrix-closure-review.md`. Qualidade real e demais critérios continuam abertos. Os ensaios semânticos locais registram reprovações; não atestam autonomia nem autorizam reduzir os critérios.

3.1–3.4 estão concluídas nos respectivos contratos de observação rica, partial-observation-flow, captura e actionability-closure-review. Restam os critérios independentes de efeito/entrega em5 e a qualidade real9.4–9.6. Os relatórios distinguem contratos com modelos controlados de avaliações semânticas reais.

`tasks.md` mantém a checklist e a sequência única. `design.md` define as decisões e os limites de integração.

As tarefas4.4–4.6 já encerraram a revisão de contrato dos adaptadores com fixtures nativas. Incrementos posteriores reforçaram filas/workers e validade de foco/alvos;3.4 foi encerrada pela conferência integral de alvos;4.7 permanece aberta. A qualidade semântica local continua reprovada. Ver o estado de referência em `design.md`; não confundir contrato de transporte com avaliação real9.5.

## Capabilities

### New Capabilities

- `agent-effect-verification`: expectativa, efeito, impacto, proveniência e raciocínio visual sobre frames reais; consolida a capability da change anterior, agora sincronizada no catálogo principal.
- `rust-agent-sidecar-runtime`: protocolo privado, supervisão, persistência recuperável, recursos e distribuição do sidecar; consolida a capability da migração Rust, agora sincronizada no catálogo principal.

### Modified Capabilities

- `agent-loop-runtime`: progresso, reconciliação proativa, diagnóstico, assistência, intervenção e retomada durável num único ciclo.
- `agent-permissions`: risco contextual, consentimento correlacionado e preservação da autoridade Rust.
- `model-backends`: contratos atuais sem clientes Node aposentados, capacidades verificadas, triagem calibrada e exposição autorizada de imagens.
- `page-understanding`: DOM-first integrado ao caminho ativo, evidência parcial explícita e consulta adicional sob demanda.
- `action-execution`: ferramentas nativas autorizadas e separação entre execução operacional e efeito/entrega.
- `browser-security-hardening`: consentimento de saída de imagens, conteúdo não confiável e prevenção de exfiltração no fluxo do agente.
- `test-coverage`: matriz consolidada de requisitos, regressões, avaliações reais, falhas e gates por plataforma.

## Impact

Core, protocolo, providers e persistência Rust; percepção, ferramentas, consentimento e chat Electron; eventos/UI; harnesses, CI, empacotamento, documentação e specs. As três filas de origem permanecem como histórico até a reconciliação final, sem checkboxes promovidos por transferência. Esta revisão prepara o plano; não modifica implementação, renova evidência de runtime ou autoriza publicação.

O fechamento comportamental de8.4 está em diagnostic-recovery-chain-contract.md: três cadeias nativas com julgamentos controlados, sem promoção dos gates reais/de distribuição.

3.2 concluída no comportamento de contexto/consulta sob limites declarados; ver partial-observation-flow-contract.md. Modelos reais e distribuição mantêm seus gates.


Fechamento de3.3: capture-stabilization-closure-review.md e visual-frame-flow/closure-review.json mapeiam captura, overlays, proveniência, estabilização, limites e cancelamento. Origem unify-agent-verification-and-recovery:3.2 implementada;:3.4 permanece parcial. Provas nativas com respostas semânticas controladas; qualidade real, recursos globais e release não atestados.


Fechamento de3.4: actionability-closure-review.md confere cada critério original com três rodadas dos oito harnesses atuais,24processos/411casos nativos. Modelos/Rust/chat/UI não participam desses ensaios de componente; provas de integração do predecessor mantêm seu escopo e produtores. Sem promoção de origens;18/32/13,not-attested.


### Disponibilidade de validação confirmada

Disponibilidade confirmada pelo usuário: ainda não há hosts Windows x64/Linux x64 nem avaliador multimodal real autorizado. Continuar o trabalho no Mac; preservar os critérios externos como pendentes, sem substituir aceite real por simulação.
