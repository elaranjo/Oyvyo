## Context

O agente possui partes de recuperação, intervenção humana e visão, mas o caminho ativo não estabelece uma autoridade única sobre seus resultados. Em `src/core/browser_task_runtime.ts`, a combinação entre sucesso operacional e alteração da assinatura da observação pode concluir ações; foco, dimensões e outros detalhes também alteram essa assinatura. Em `src/ai/assistant_response.ts`, o crítico visual depende de `localModels`, não fornecido pelo caminho atual de `src/main/chat.ts`, e recebe uma expectativa genérica. `local_models.ts` pode devolver ausência de avaliação; o comentário sobre fallback externo não representa uma integração multimodal completa.

No sidecar Rust, alguns erros acionam recuperação externa, enquanto esgotamento de planejamento e conclusões inválidas podem chegar a ajuda por outros caminhos. O indicador de recuperação externa tentada não distingue uma resposta recebida de uma estratégia executada e posteriormente refutada. A avaliação do efeito anterior também está acoplada ao planejamento seguinte.

O relato corrigido da busca estabelece a sequência de regressão: o agente preencheu o campo, pediu ajuda sem submeter a busca e só executou a submissão depois da orientação “se vira”. Portanto, o primeiro passo não produziu os resultados pedidos nem demonstrou um bloqueio real. A trilha deve distinguir preenchimento de submissão e a recuperação deve reavaliar o objetivo e o estado atual, em vez de transformar uma resposta de planejamento que pede ajuda em decisão terminal.

O mapeamento dos pontos decisórios existentes orienta a aplicação desta change:

| Ponto atual | Comportamento encontrado | Destino nesta change |
| --- | --- | --- |
| `src/core/browser_task_runtime.ts` loop, limite suave e `decision.kind === "help"` | O adaptador abre assistência no limite suave; executa e observa no Chromium, calcula `successful` pela mudança da assinatura e pelo resultado do comando. | Adaptador informa execução e evidências; apenas o runtime decide progresso, recuperação e elegibilidade de assistência. Limite suave inicia revisão. |
| `crates/oyvyo-agent-sidecar/src/main.rs::next_action_with_planner` | `previous_effect` do planejador é aplicado durante a próxima decisão; `external_recovery_attempted` pode encerrar antes de nova avaliação; respostas inválidas esgotadas chegam a ajuda. | Avaliação autoritativa independente; reconciliar expectativa pendente antes de contadores e decisões de ajuda; estado de recuperação discrimina proposta, execução e resultado. |
| `crates/oyvyo-agent-sidecar/src/main.rs::action_result` e `Request::AgentActionResult` | Booleano `success` e `pageChanged` registram execução/alteração, não resultado esperado. | Resultado tipado de execução e avaliação de efeito/impacto com referências de evidência. |
| `src/main/chat.ts` e `runBrowserTask` | Conectam provider de planejamento, Qwen/ShowUI, Laya e atividade humana, mas o runtime ativo não recebe avaliação de efeito visual orientada pela expectativa. | Uma tarefa mantém a mesma identidade enquanto observação, verificação visual, raciocínio, escalonamento e retomada passam pelos contratos do sidecar. |
| `ModelRuntime::analyze_image`, `VisionAnalyze`, `providers.rs::complete` | ShowUI pode analisar imagens localmente; adaptadores externos atualmente completam mensagens de texto. | Adaptadores multimodais tipados recebem screenshots apenas quando o modelo selecionado suporta visão e a tarefa precisa de interpretação visual. |
| Gate Laya pós-observação e eventos em `src/main/tabs.ts` | Laya decide apenas continuar/deferir o planejamento; input humano pode pausar e mais tarde retomar. | Laya faz triagem estruturada de efeitos; atividade invalida planos antigos e dispara reconciliação antes da retomada automática. |

Esta change complementa `adaptive-agent-recovery-and-collaboration`, completa mas ainda não arquivada, e a migração `rust-agent-sidecar-architecture`. Não modifica seus artefatos nem duplica suas capacidades como deltas contra specs inexistentes. O requisito legado de inferência in-process em `model-backends` continua sendo responsabilidade da migração Rust; a integração aqui usa o caminho ativo do sidecar.

## Goals / Non-Goals

**Goals:**
- Verificar consequências em relação à expectativa da ação e ao objetivo original, inclusive quando nada muda.
- Recuperar e escalar sem pedir orientação que o próprio agente ainda pode produzir.
- Conectar visão e raciocínio com contratos explícitos, evidências atuais e capacidades reais dos modelos.
- Retomar automaticamente a mesma tarefa após intervenção humana, preservando limites e histórico.
- Tornar cada decisão de progresso, assistência e conclusão auditável e testável.

**Non-Goals:**
- Implementar regras para Google, autocomplete, seletores específicos ou convenções obrigatórias de acessibilidade.
- Garantir sucesso em qualquer página, remover limites, executar ações sem autorização ou treinar pesos durante uma tarefa.
- Substituir a migração Rust ou persistir screenshots/conteúdo de formulários como memória de aprendizado.

## Decisions

### 1. Uma autoridade de execução e um ciclo explícito

O runtime Rust será o proprietário de estado, expectativa pendente, progresso, recuperação, orçamentos, assistência e conclusão. Electron observa e executa comandos autorizados; modelos retornam propostas e avaliações. Nenhum adaptador converte, sozinho, `changed`, resposta vazia, limite suave ou falha de parsing em conclusão ou pedido de ajuda.

```text
observar → planejar → autorizar → executar → observar → verificar
               ↑                                       │
               ├──────── efeito confirmado ────────────┤
               ├──────── investigar / adaptar ─────────┤
               └──────── escalar e reconciliar ─────────┤
                                                       ├─ verificar objetivo → concluir
                                                       └─ avaliar bloqueio → aguardar humano

intervenção humana → suspender mutações → invalidar decisões antigas
                 → observar estado estabilizado → verificar → retomar
```

Uma espera limitada por estabilização faz parte da observação, não comprova progresso. Em páginas continuamente dinâmicas, usar uma janela limitada e representar instabilidade na evidência; não esperar silêncio global indefinidamente. Ações dependentes aguardam a verificação da anterior. Ações investigativas podem continuar após resultado inconclusivo quando não pressupõem o efeito que falta confirmar.

Alternativa rejeitada: acrescentar mais verificadores independentes em TypeScript. Isso preservaria divergência entre quem executa, quem encerra e quem pede ajuda.

### 2. Contratos de expectativa, execução e evidência

Evoluir `protocol.rs`, os tipos de `oyvyo-core` e `rust_sidecar_client.ts` de maneira aditiva, negociando a capacidade `agent.effect-verification.v1`. Definir estruturas tipadas equivalentes a:

| Contrato | Conteúdo obrigatório |
| --- | --- |
| Expectativa | tarefa e revisão do objetivo, ação, resultado observável esperado, relação com o passo, evidência necessária |
| Execução | ação, tentativa, início/fim, enviado/concluído operacionalmente/falhou/desconhecido, erro tipado |
| Observação | perfil/aba, geração, instante, URL, evidência estruturada, referências visuais e proveniência da alteração |
| Avaliação | expectativa e gerações comparadas, efeito, impacto, evidências referenciadas, origem do julgamento, incertezas |
| Recuperação | hipótese, estratégia, tentativas distintas, resultado verificado, disponibilidade dos modelos e orçamento restante |

O efeito será `confirmed`, `not_confirmed` ou `uncertain`. O impacto será `nonblocking`, `requires_adaptation`, `error_or_blocked` ou `uncertain`. Os dois eixos são independentes: uma animação irrelevante pode não impactar o trabalho e ainda assim não confirmar a submissão esperada. `not_confirmed` precisa de observação suficiente; captura incompleta não vira prova negativa. Erro operacional também exige reconciliação quando o comando pode ter produzido efeito parcial.

Toda resposta assíncrona carrega tarefa, revisão do objetivo, ação e geração de observação. Respostas antigas não alteram estado. Durante transição, `success` legado significa apenas execução operacional; `previous_effect` do planejador é informação consultiva e não substitui a avaliação aceita pelo runtime. Sidecars sem a capacidade negociada não recebem payloads desconhecidos: a funcionalidade fica indisponível com diagnóstico explícito, sem declarar a nova garantia ativa.

### 3. Laya faz triagem; modelos com visão interpretam imagens

Laya recebe um resumo textual/estruturado de objetivo, expectativa, evidências antes/depois, limitações e histórico recente. Sua saída decide prioridade de investigação e encaminhamento. Não recebe imagens nem decide sucesso apenas por alteração de assinatura. O gate atual de timing não será reaproveitado como se já verificasse efeitos.

Seu escore atual é derivado da distribuição de escolhas, não uma probabilidade calibrada de acerto. O roteamento começa conservador, com triagem consultiva; qualquer limiar que dispense avaliação adicional exige calibração em conjunto separado dos exemplos de desenvolvimento. Laya indisponível, modelo ainda carregando, truncamento relevante ou baixa confiança encaminham para avaliação disponível, sem espera infinita e sem fallback implícito para sucesso.

A verificação de uma imagem cabe a um modelo que aceite a imagem e tenha capacidade efetiva de raciocínio visual: um modelo local multimodal adequado ou um LLM externo multimodal configurado. O frame original, a expectativa e o contexto da observação são enviados juntos ao avaliador; descrições do ShowUI ou de outra ferramenta visual podem ajudar a localizar evidência, mas não substituem a avaliação da imagem pelo modelo de raciocínio. Um modelo apenas textual não confirma um efeito visual com base numa descrição indireta. Se não houver avaliador visual disponível, a conclusão fica incerta e segue recuperação/escalonamento. Contradições entre DOM, imagem e raciocínio permanecem explícitas até nova observação ou avaliação mais capaz.

Quando o modelo local não produzir avaliação fundamentada ou estratégia útil, usar o modelo externo configurado. Se o problema exigir visão, esse modelo precisa aceitar imagens de verdade; suporte do provider não garante suporte do modelo selecionado. Estender os adaptadores Rust em `providers.rs` para conteúdo multimodal nativo dos backends suportados, em vez de criar outro controlador em TypeScript. Os clientes existentes são referência de formatos e capacidades, não outra autoridade de recuperação.

### 4. Captura visual faz parte da observação vigente

O Electron captura frames antes/depois quando necessários, remove overlays de marcação e associa cada frame à mesma geração da evidência estruturada. Uma captura cuja geração mudou durante a operação será descartada ou identificada como inconsistente. Ausência de frame anterior será declarada; o modelo não recebe instrução para inventar uma comparação.

Manter no máximo o par atual por avaliação em trânsito; limitar tamanho e dimensões antes de transportar pelo protocolo. Payloads de imagem ficam transitórios, nunca em logs ou memória de aprendizado. Aplicar a política vigente de proteção de dados e exposição ao provider configurado; conteúdo removido ou não disponível reduz a evidência, sem sucesso presumido. Validar limites também no receptor e liberar buffers em conclusão, cancelamento e invalidação.

Os limites iniciais por tarefa são: captura de até 3 MiB e 1920 × 1200 pixels; payload total de até 5 MiB; avaliação por modelo em até 30 s; e janela de estabilização de até 800 ms. A configuração aceita captura entre 64 KiB e 4 MiB, payload entre 128 KiB e 6 MiB (com espaço suficiente para a codificação base64), dimensões máximas entre 320 × 240 e 3840 × 2160, prazo de avaliação entre 1 s e 90 s e estabilização entre 0 e 5 s. O limite de linha do protocolo permanece em 8 MiB e funciona como teto adicional; configuração incompatível é rejeitada antes de criar a tarefa. O runtime limita o tempo de estabilização e a inferência local/externa; capturas acima do teto ou maiores que as dimensões configuradas não são enviadas para análise.

Alternativa rejeitada: transformar base64 em texto ou substituir a captura por uma descrição quando a tarefa exige interpretação visual. A descrição pode ser evidência auxiliar; não equivale a uma imagem avaliada pelo provider.

### 5. Recuperação guiada por hipóteses e evidências

Cada tentativa registra hipótese, efeito esperado e resultado observado. Repetição significa mesma estratégia sem nova evidência relevante, não igualdade literal de comando nem diferença cosmética de seletor. O modelo propõe estratégias alternativas; o runtime exige referência à evidência e impede repetir indefinidamente uma hipótese já refutada. Repetições justificadas por novo estado ou falha transitória continuam possíveis dentro do orçamento.

Separar contadores de reparo de resposta do modelo, ações realmente executadas, estratégias verificadas, falhas de provider e teto global. Os atuais quatro reparos de planejamento e dois episódios sem progresso podem permanecer como valores iniciais de gatilho para revisão/escalonamento; não são provas de necessidade humana. O limite suave de ações inicia revisão de progresso e orçamento. O teto global permanece finito e não é zerado por “se vira”.

Substituir `external_recovery_attempted` por ciclo explícito: `not_requested`, `requested`, `proposed`, `executed`, `verified_failed`, `verified_progress` e `unavailable`. Uma proposta externa válida percorre autorização, execução e verificação antes de ser classificada como falha. Uma proposta inválida segue reparo limitado; falha de provider não conta como estratégia executada.

Todas as saídas locais — parsing, resposta vazia, conclusão sem evidência, enqueue inválido, repetição e ausência de progresso — retornam ao mesmo avaliador. Reconciliar efeitos pendentes antes de consultar contadores. Usar prazo por chamada e uma repetição para falha transitória; autenticação inválida e capacidade ausente não são repetidas sem mudança de configuração. Não repetir ações possivelmente aplicadas antes de reobservar.

### 6. Assistência depende de uma contribuição humana identificável

Uma única política decide entre continuar, investigar, escalar, aguardar humano ou suspender por limite operacional. Pedido de assistência exige:

1. Dependência humana demonstrada, como informação, decisão ou acesso que o agente não possui; **ou**
2. Recuperação fundamentada esgotada, escalonamento disponível realizado e verificado (ou indisponibilidade explicitada), sem próxima investigação útil e segura dentro do orçamento.

O pedido registra bloqueio observado, tentativas relevantes, situação do escalonamento e contribuição esperada. Não exigir tentativas inúteis quando há dependência humana clara. Permissão de ação continua em fluxo próprio; recuperação não contorna autorização.

Baixa confiança, poucas ações, ausência de mudança, erro de parsing ou limite suave isolados nunca bastam. Teto global atingido produz suspensão operacional explícita e checkpoint; não inventa uma pergunta que o usuário possa responder. Cancelamento e infraestrutura irrecuperável têm estados terminais próprios. Todos os estados de espera liberam a interface sem apagar a tarefa ou declarar sucesso.

### 7. Intervenção humana e conclusão reconciliam a mesma tarefa

Eventos de input distinguem agente, humano e origem desconhecida. Ao detectar intervenção humana, suspender novas mutações e invalidar planejamento/avaliação em voo. Depois da interação cessar e de uma observação válida, avaliar o que mudou e retomar automaticamente a mesma tarefa. Não disputar foco com o usuário. Origem desconhecida causa reconciliação, não atribuição automática ao humano.

Orientação textual mantém objetivo, tentativas e limites; pode alterar a revisão do objetivo quando realmente muda o pedido. “Se vira” não adiciona evidência técnica nem restaura orçamento. A reconsideração autônoma que essa frase provoca precisa já ter ocorrido antes de um pedido elegível de assistência.

Conclusão é uma avaliação separada contra o pedido original e sua entrega esperada. “Pesquisar X” com intenção de abrir resultados pode terminar com resultados verificados; “pesquisar X e responder Y” exige resposta apoiada nas fontes observadas. O modelo interpreta o objetivo; o código não implementa um classificador por palavras de busca. Citação válida ou ação confirmada isolada não conclui a tarefa.

Memória de experiências armazena apenas resumos sanitizados, categorias de estratégia, proveniência e resultado confirmado, preservando os hashes existentes. Uma intervenção humana pode ensinar uma hipótese reutilizável; sua validade depende do efeito observado. Memórias recuperadas orientam hipóteses e nunca autorizam ações ou garantem sucesso na nova página. Aprendizado aqui significa uso verificável de histórico e memória, não atualização dos pesos.

### 8. Integração incremental e prova do comportamento

Implementar por contratos, runtime, captura e modelos, recuperação, intervenção/UI e avaliação. Cada etapa tem testes de contrato antes de ligar o caminho ativo. Comparações em modo observação são permitidas, mas apenas uma política controla ações. Ativar a capacidade depois de integrar `src/main/chat.ts` ao ciclo completo; evitar entregar helpers novos sem conexão de produção.

Instrumentar transições com IDs, timestamps, classificações, estratégia e razão de ajuda/suspensão, sem payload sensível. Isso precisa distinguir “preencheu”, “submeteu”, “verificou resultados” e “recebeu orientação”, sem depender da interpretação posterior de um log de controles.

Testes determinísticos cobrem invariantes e corridas. Avaliações reais com navegador e modelos cobrem percepção e decisões. Usar páginas controladas com ground truth, páginas sem semântica padrão e variantes não usadas para ajustar prompts; busca e autocomplete são apenas cenários. Registrar conclusão real, falsos sucessos, pedidos prematuros, repetição sem informação, escalonamento e latência. Todos os cenários obrigatórios precisam demonstrar suas expectativas antes de ativação por padrão. Modelo indisponível deixa a aceitação pendente, não transforma mocks em validação real.

## Risks / Trade-offs

- Mais verificação aumenta latência e custo: usar evidência estruturada suficiente quando disponível e capturas limitadas, sem comprometer a validade da conclusão.
- Modelos pequenos podem concordar numa interpretação errada: registrar incerteza e testar contradições/holdout; não somar confiança declarada como prova.
- Regras excessivamente rígidas podem impedir investigação: bloquear ações dependentes de efeito não confirmado, permitindo investigações seguras e fundamentadas.
- Intervenção e navegação geram corridas: geração da observação e revisão do objetivo invalidam decisões antigas antes de mutações.
- Limites podem ser confundidos com abandono: manter checkpoint, estado explícito e possibilidade de retomada, sem auto-reset ilimitado.
- A migração Rust está em andamento: integrar nos contratos ativos, validar negociação e manter alterações desta change isoladas de reescritas de requisitos legados.

## Migration Plan

Adicionar os contratos de forma compatível e negociar cada capacidade antes de enviar novos campos ou imagens; sidecars antigos continuam no caminho anterior e não anunciam garantias de verificação que não oferecem. Integrar em etapas — estado e verificação no runtime, observação visual, roteamento de modelos, recuperação, intervenção e interface — mantendo a nova política desativada até que a trilha de produção e os cenários críticos estejam ligados e validados. Depois da aceitação determinística e das avaliações com modelos reais, ativar por padrão para componentes que anunciem a capacidade. O rollback desativa a capacidade integrada e retorna ao caminho compatível, preservando checkpoints e estado da tarefa; a change 9.10 documenta e verifica esse retorno.

## Reconciliação de estado — 2026-10-29

As descrições de lacunas no contexto acima representam o diagnóstico que motivou a mudança, não um inventário atualizado de ausência de implementação. A reconciliação em `tasks.md` identifica o que já existe, sua cobertura e os critérios ainda pendentes. Avaliação de efeito, reconciliação proativa, intervenção humana e partes da recuperação já estão no caminho `main/chat.ts` → `browser_task_runtime.ts` → sidecar Rust. A orquestração de I/O e chamadas de avaliação continua distribuída; Rust valida transições e detém o estado autoritativo.

Decisões confirmadas pelo usuário: manter DOM/acessibilidade/CDP como fonte primária, com visão sob demanda devido à demora e aos erros observados no antigo vision-first; manter Laya residente durante a vida do navegador quando instalado, independente do painel. Instalação ausente e preparação não equivalem a serviço pronto.

Aprovação de limpeza de legado está registrada nos itens reabertos 8.5–8.6 de `rust-agent-sidecar-architecture/tasks.md`. Não implica conclusão da limpeza, capacidade multimodal local adicional ou aceitação com modelos reais. O envio de screenshots pelo runtime ativo ainda precisa respeitar `allowRemoteScreenshotAnalysis`; transporte multimodal existente não comprova autorização de exposição.
