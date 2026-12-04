## Why

A consolidação estrutural entregue em `e312355` removeu o legado, mas o desenho agêntico ainda tem implementação parcial e critérios de aceitação distribuídos. Esta change é a fila única para completar e comprovar esse desenho, preservando o trabalho entregue e distinguindo integração local de capacidade aceita em produção.

A primeira versão deve funcionar para conversa, leitura da página e ações simples. Hoje pedidos de leitura entram no fluxo geral de automação, o que pode levar a verificações e ações desnecessárias antes de entregar uma resposta. O desenvolvimento será reorganizado em incrementos completos e verificáveis, preservando as evoluções, decisões e evidências existentes.

## What Changes

- Entregar primeiro entendimento da intenção e conversa; em seguida leitura e resposta sobre a página; depois ações simples, sempre com testes pela entrada real de chat e navegador.
- Fazer triagem sem página para conversa claramente independente; em pedidos possíveis de navegador, observar e sanitizar a aba ativa antes da decisão de destino, priorizando o site já aberto e mantendo destino externo explícito. Revalidar o documento e apresentar falhas com etapa/categoria segura; medir a chamada de triagem separadamente.
- Validar o fluxo de referência solicitado: pesquisar no Google, escolher e acessar uma página pertinente, ler seu conteúdo e responder com um resumo fundamentado na página efetivamente acessada. Não tratar snippet ou clique como resumo; informar bloqueio, acesso parcial ou indisponibilidade.
- Organizar entregas, provas locais e limitações por marco. Preservar todos os 60 itens atuais, suas marcações, critérios e referências; alocar exigências amplas às fases adequadas sem considerá-las concluídas ou eliminadas.
- Incorporar os critérios restantes de `rust-agent-sidecar-architecture`, `unify-agent-verification-and-recovery` e `agent-proactive-task-completion`, com um proprietário por tarefa e rastreabilidade das origens.
- Completar observação, planejamento, autorização, execução, verificação e recuperação conforme a intenção e o tipo de operação, mantendo estado e transições sob autoridade Rust; conversa e leitura não devem exigir etapas de mutação.
- Completar fronteiras de dados, consentimento contextual e proteção contra instruções de conteúdo não confiável nos caminhos de navegação, formulário, imagem, clipboard, arquivo e compartilhamento.
- Integrar observação DOM/acessibilidade/CDP, consulta contextual adicional, alvos atuais e visão sob demanda, com limitações explícitas.
- Completar adaptadores e seleção por capacidade efetiva, avaliações independentes, entrega de respostas/sínteses, intervenção humana, memória verificada e recuperação durável sem replay incerto.
- Integrar ferramentas nativas autorizadas, eventos/UI e trilha sanitizada à entrada real de chat, preservando isolamento normal/privado e concorrência.
- Comprovar qualidade com a OpenAI e gpt-5-mini em cenários sintéticos e páginas holdout; manter testes dos demais provedores fora desta rodada e os gates de segurança, desempenho e distribuição aplicáveis pendentes até haver evidência.

Após o marco 0.7, o próximo incremento da edição com provedores externos começa pelo boot do navegador e do chat ocioso (10.1). Em seguida, medir o percurso do pedido até a entrega correta no chat (10.7) e usar essa linha de base para restringir capturas de tela às tarefas que exigem pixels (4.7). A fila e os critérios verificáveis estão em [tasks.md](tasks.md). Experimentos de transporte, protocolo por turno e UX seguem a ordem e as condições de comparação descritas em [design.md](design.md).

## Decisões e limites preservados

DOM/acessibilidade/CDP são a primeira fonte: vision-first apresentou demora e erros recorrentes. Visão entra sob demanda somente quando houver modelo externo multimodal capaz e autorizado. Desativar Qwen2.5-0.5B, ShowUI-2B e Laya no produto, inclusive inicialização, seleção, download e fallback automáticos; preservar código e evidências como estudo futuro, sem apagar pesos do usuário. Usar provedores externos; nesta rodada testar exclusivamente a OpenAI com gpt-5-mini.

A limpeza aprovada pertence à baseline: retirar legado e dependências sem consumidores necessários, separar helpers ainda usados, aposentar orquestração antiga, remover a promessa de memória semântica/vetorial não implementada, nomear corretamente o roteamento heurístico e descartar benchmarks simulados como evidência de desempenho real. Não repetir remoções entregues. A tarefa11.1 reconciliou as filas históricas e as specs principais com evidência; transferência não significa implementação.

O escopo é o desenho agêntico. Não inclui trocar Electron, criar multiagentes ou banco vetorial, redesenhar a UI, comprar credenciais/certificados nem publicar automaticamente. Isolamento, lifecycle e gates existentes são pré-requisitos compartilhados.

## Estado e execução

**Prioridade revista:** intenção e conversa → leitura e resposta → ações simples → busca, acesso a fonte e resumo → evolução e aceite ampliados. A primeira versão compreende as três primeiras capacidades e inclui o fluxo de referência como integração entre elas. A segurança proporcional a cada operação permanece desde o início; visão, recuperação avançada e distribuição completa evoluem segundo seus próprios requisitos.

Na revisão histórica da proposta, a fila registrava **35/68 tarefas marcadas e 33 abertas**, incluindo oito marcos de entrega novos, nove deltas, **133 cenários ativos** e **63 critérios de origem**. Na auditoria conservadora após a mudança de modelos, **1 origem permanece implementada, 49 parciais e 13 sem prova**; o aceite permanece **not-attested**. A matriz anterior foi preservada; as medições históricas não são atribuídas ao candidato atual. Essas unidades não representam porcentagem de produto pronto.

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

Disponibilidade histórica: não havia hosts Windows x64/Linux x64 nem avaliador multimodal real autorizado. A decisão posterior selecionou deepseek-v4.1-flash:cloud para testes sintéticos no Mac; uma nova decisão substituiu esse modelo por gemma4:31b-cloud; disponibilidade anunciada e permissão para dados sintéticos não comprovam qualidade multimodal nem autorizam imagens reais privadas. Manter gates de outras plataformas pendentes.


## Decisão aprovada: expectativa observável tipada

O usuário aprovou o contrato tipado em typed-expectation-contract.md; a decisão posterior substitui a escolha de Qwen0.5B por provedores externos e mantém esta fila única. Completar5.1 com proposta fechada de sujeito/predicado, vínculo e validação nativos, negociação privada e recuperação atual, sem conversão automática de thought. As55tarefas e33concluídas permanecem; adoção do desenho não é implementação ou qualidade aceita.

## Revisão de direção: modelos externos

A decisão anterior de manter modelos embarcados fica substituída. O endpoint Ollama local pode encaminhar inferência à nuvem; `gemma4:31b-cloud` usa processamento remoto. Testes devem usar apenas dados sintéticos e não devem expor credenciais, perfis reais, conteúdo de páginas privadas ou imagens sem autorização. A rodada atual usa `gpt-5-mini` na OpenAI, com dados sintéticos; as avaliações anteriores do Ollama permanecem históricas. A conexão simples e a disponibilidade do modelo não demonstram qualidade agêntica nem aceitação. A OpenAI anuncia capacidade de visão para o modelo informado; verificar recepção e interpretação de imagens sintéticas antes de creditar capacidade visual. Imagens reais continuam sujeitas ao consentimento explícito por perfil e à política de exposição. Ollama, Gemini e Claude permanecem opções suportadas, sem alegar testes reais deles nesta rodada. Mudanças futuras de modelo ou escopo externo exigem decisão específica.

As contagens anteriores e conclusões envolvendo modelos embarcados são histórico, não evidência de implementação ou aceite da nova direção. Atualizar as demais specs, o desenho, a fila e a rastreabilidade para refletir o novo escopo antes de executar a implementação; manter pendentes os critérios de segurança, recuperação, qualidade e distribuição ainda aplicáveis.

## Revisão da confirmação de entrega externa

A conclusão requer revisão semântica separada antes da transição nativa terminal, correlacionada à observação e ao objetivo atuais. Essa defesa probabilística somente será habilitada como confiável após qualificação com modelo real, casos adversariais e holdout; falha, divergência ou ausência de evidência mantém a entrega inconclusiva. O ensaio com página sintética que contradiz a conclusão está preservado em `docs/evidence/complete-agent-architecture/external-schema-guidance/`.
