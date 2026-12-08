## Context

O runtime já sabe aguardar uma contribuição humana e incorporar orientação à tarefa. No caminho de autorização, `PermissionManager.request` devolve um booleano. A ausência de um apresentador e a expiração podem chegar ao runtime como recusa e levar a `aborted`. Em `src/main/chat.ts`, eventos de espera e retomada escrevem sobre o corpo da mesma mensagem. O painel React já exibe planos, progresso, diagnóstico e um controle de consentimento vinculado ao pedido. Esses pontos permitem corrigir a continuidade antes de habilitar o novo renderer.

## Goals / Non-Goals

O trabalho cobre o percurso entre a decisão do agente, o histórico do chat e a interação de volta ao runtime. O renderer é local ao painel Electron. Hospedar agentes de terceiros, carregar catálogos remotos e ampliar a retenção do histórico são mudanças independentes.

## Decisions

### 1. Manter o estado da tarefa e projetar a conversa a partir dele

O sidecar conserva a autoridade sobre as transições e permissões. O processo principal correlaciona os eventos por perfil, conversa, tarefa, revisão do objetivo e identificador da interação. Cada descoberta, pergunta, resposta e decisão recebe uma entrada identificável no turno. O progresso repetitivo usa uma área atualizável. Incluir a consequência de uma resposta no próximo evento significativo permite entender por que a tarefa retomou. Reescrever um único corpo por turno perderia esse vínculo.

Quando houver dependência humana admitida pela política existente, o runtime emite a pergunta, o dado que falta e a etapa que ele desbloqueia. O chat oferece resposta aberta, opções quando conhecidas ou uma instrução para atuar diretamente na aba. Usar o mesmo caminho de orientação para escolhas e texto. Uma consulta de status lê o estado atual. Uma correção altera a estratégia ou revisa o objetivo conforme o conteúdo. Durante uma espera automática, comunicar o alvo da espera e a condição de retomada. Falhas técnicas recebem diagnóstico próprio.

### 2. Compor a superfície no turno e validar nas duas direções

Adotar o renderer React oficial compatível com A2UI 1.0 e um catálogo empacotado do Oyvyo. Confirmar versão, compatibilidade com React/Electron e carregamento local no primeiro teste de integração. O agente pode escolher entre componentes e compor uma apresentação com os dados disponíveis. O host usa fatos de execução para progresso e consentimento e valida referências de fonte, campos e seleções. Templates fixos por site restringiriam as perguntas que os usuários podem fazer.

Validar os envelopes nos dois sentidos pelos esquemas oficiais. Suportar criação, atualização de componentes e dados e remoção de superfície. Vincular a superfície ao turno e filtrar ações de retorno pelo catálogo, tarefa e revisão. Tratar funções fora do catálogo como indisponíveis. Eventos de uma superfície não podem chamar comandos arbitrários, nem criar aprovações. Ao excluir ou substituir a superfície, conservar a síntese textual no histórico e desativar os controles obsoletos. Manter texto legível desde a criação, inclusive se o renderer falhar. [Esquemas oficiais A2UI 1.0](https://a2ui.org/specification/v1.0/schemas/) · [Lançamento e renderer React](https://developers.googleblog.com/a2ui-10-build-delightful-fast-reliable-agentic-experiences/)

O catálogo inicial cobre comparação com fonte e trecho, seleção, pergunta e revisão de campos. Para comparações, associar cada item à evidência observada pelo navegador e manter identificadores estáveis quando a ordem mudar. O compositor permanece disponível e inclui o escopo da seleção ao encaminhar uma pergunta. Dados de página, rótulos e conteúdo do modelo passam pelos filtros já usados no chat. Campos privados continuam pelo mecanismo de entrada privada, com representação ocultada no histórico.

### 3. Registrar o resultado real de cada autorização

Substituir o booleano no caminho de chat por um resultado tipado de ponta a ponta. A interface do host identifica o pedido que conseguiu apresentar. Falta de apresentador, falha do canal e ausência de confirmação de apresentação devem resultar em estado de entrega indisponível ou não confirmada. Uma confirmação de renderização só estabelece que o controle foi apresentado na interface. Para pedidos apresentados, a passagem do prazo produz expiração. A decisão explícita do usuário resolve o pedido como aprovado ou recusado. Cancelamento da tarefa e invalidação do contexto conservam motivos próprios. Decisão e expiração concorrentes têm um único desfecho.

O modelo pode propor uma revisão do formulário. O host apresenta o consentimento vigente com ação, alvo, destino, consequência e risco, usando o controle confiável existente. Correção, mudança relevante da página ou mudança de destino invalidam a autorização antiga. Apenas uma decisão atual e vinculada ao pedido permite o despacho.

Na expiração ou falha de apresentação, encerrar a tentativa da ação e confirmar a suspensão da tarefa pelo mecanismo de checkpoint existente. Mostrar o progresso recuperável e oferecer **Retomar**. Na retomada, reobservar, reconciliar possíveis efeitos prévios e obter um novo pedido se necessário. Recusa explícita impede aquela ação e permite outra orientação. Cancelar a tarefa encerra a espera. Repetir o comando automaticamente após um timeout poderia duplicar um efeito ou usar autorização obsoleta.

### 4. Compatibilidade e reabertura do painel

Adicionar campos opcionais ao contrato de mensagem, mantendo a leitura das conversas existentes e o texto usado pelos mecanismos de histórico e entrega verificada. Reabrir o painel reconstrói a projeção a partir do estado válido do host. Uma entrada histórica pode explicar uma decisão, mas só uma pendência vigente pode receber resposta. Aplicar as regras existentes de persistência por perfil e recuperação após reinício. Tarefas privadas permanecem na memória da sessão.

## Risks / Trade-offs

- **Excesso de atualizações** → agrupar repetições e anunciar por acessibilidade apenas descobertas significativas, mudanças de responsável e pedidos de decisão.
- **Perda ou duplicação de eventos** → reconciliar a projeção com o estado do host, deduplicar identificadores e rejeitar interações vencidas ou provenientes de outra conversa.
- **Falha do renderer ou do checkpoint** → manter pergunta e orientação por texto, acesso ao consentimento nativo quando disponível e indicar quais partes da tarefa puderam ser recuperadas.
- **Confusão entre intenção e efeito** → registrar preparação, despacho e confirmação separadamente. Quando o efeito for incerto, reobservar antes de oferecer outra tentativa.

## Migration Plan

Entregar primeiro o resultado tipado de autorização, a continuidade da tarefa e o histórico em texto. Integrar em seguida o catálogo e as superfícies, preservando a leitura de mensagens existentes. Se for preciso retirar o renderer, o host volta à apresentação textual e ao controle nativo de consentimento, mantendo as correções de estado e histórico. Verificar esse percurso com o chat do Oyvyo e páginas locais controladas antes de considerar a funcionalidade aceita.
