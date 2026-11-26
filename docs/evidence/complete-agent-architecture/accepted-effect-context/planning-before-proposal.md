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

A limpeza aprovada pertence à baseline: retirar legado e dependências sem consumidores necessários, separar helpers ainda usados, aposentar orquestração antiga, remover a promessa de memória semântica/vetorial não implementada, nomear corretamente o roteamento heurístico e descartar benchmarks simulados como evidência de desempenho real. Não repetir remoções entregues. Reconciliar as filas históricas com evidência na tarefa 11.1; transferência não significa implementação.

O escopo é o desenho agêntico. Não inclui trocar Electron/modelos, criar multiagentes ou banco vetorial, redesenhar a UI, comprar credenciais/certificados nem publicar automaticamente. Isolamento, lifecycle e gates existentes são pré-requisitos compartilhados.

## Estado e execução

Revisão da change existente confirmada pelo usuário: manter uma única fila, sem criar outra change. O estado registrado é **18/55 tarefas concluídas e 37 abertas**, com nove deltas, 124 cenários congelados e 63 critérios de origem. São unidades diferentes; não representam porcentagem de produto pronto. O aceite permanece **not-attested**.

`tasks.md` contém a única checklist e a sequência de dependências. `design.md` define a arquitetura; `traceability.md` preserva as origens; `implementation-evidence.md` e os contratos auxiliares delimitam as provas por candidato. Relatórios históricos não atestam automaticamente alterações posteriores do checkout.

A retomada corrente de 8.2 é concluir o fechamento autorizado da janela: Rust/SDK já possuem contratos terminais e avaliações separadas de efeito/entrega. O serviço físico e os coordenadores normal/privado já possuem prova de componente em `terminal-window-coordinators-contract.md`. A rota opt-in já liga chat/runtime a esses serviços, selagem/proteção e avaliações, com prova de modelos/finalizador de fixture (`terminal-window-runtime-contract.md`). Falta o finalizador real: persistência e recuperação normal/memória privada, falha de escrita e teardown, saída terminal segura, shutdown/quit e continuação sem replay. A descoberta de `close-window` permanece bloqueada até essa integração. Os demais critérios abertos de 2.6–11 continuam obrigatórios, incluindo avaliações reais e distribuição nos três alvos.

## Capabilities

### New Capabilities

- `agent-effect-verification`: expectativa, efeito, impacto, proveniência e raciocínio visual sobre frames reais; consolida a capability ainda não sincronizada da change anterior.
- `rust-agent-sidecar-runtime`: protocolo privado, supervisão, persistência recuperável, recursos e distribuição do sidecar; consolida a capability ainda não sincronizada da migração Rust.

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
