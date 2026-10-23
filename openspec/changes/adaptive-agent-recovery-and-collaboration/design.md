## Context

Consulte `proposal.md` para o problema e o escopo; consulte `specs/` para os contratos observáveis.

O runtime planejado do agente vive no sidecar Rust. Electron observa a página, entrega observações atuais e executa ações autorizadas. Hoje há verificação de efeitos, contagem de algumas ações repetidas, escolha de provider baseada principalmente na rota inicial e memória de trajetórias de um fluxo anterior em TypeScript. A nova capacidade precisa conectar esses conceitos ao loop ativo sem deslocar raciocínio específico de uma página para regras estáticas.

## Goals / Non-Goals

**Goals:**

- Tratar avanço e conclusão como hipóteses verificáveis em relação ao objetivo do usuário.
- Detectar repetição e oscilação sem depender de identificar um widget conhecido.
- Usar observações e histórico para investigar, tentar uma estratégia diferente e escalar quando necessário.
- Aprender com experiências do agente e demonstrações do usuário sem confundir inferências com fatos confirmados.
- Manter a tarefa recuperável enquanto o agente cede o controle ou aguarda ajuda.

**Non-Goals:**

- Codificar fluxos, seletores, verificadores ou limiares especiais para sites ou famílias de componentes.
- Exigir que uma página implemente ARIA, HTML semântico ou outro protocolo para que o agente possa tentar compreendê-la.
- Fazer atualização online dos pesos do modelo.
- Permitir que uma experiência passada substitua a observação atual ou a validação da tarefa em curso.

## Decisions

### 1. Regras genéricas no runtime; interpretação no modelo

O runtime registra o objetivo, a expectativa de cada etapa, as ações, observações posteriores, resultado classificado e proveniência conhecida. Ele pode detectar que o estado não avançou, oscilou ou contradisse uma expectativa. O modelo interpreta as evidências, propõe causas possíveis e escolhe a próxima investigação ou estratégia.

O runtime não precisa classificar um controle como calendário, autocomplete ou formulário. Padrões ARIA, rótulos e outras pistas disponíveis enriquecem a observação quando existem; pistas ausentes ou conflitantes permanecem explícitas. Uma nova compreensão da interface deve resultar de evidência ou experiência recuperada, sem exigir uma nova regra de interação no código.

### 2. Resultado esperado precede a ação

Antes de executar uma ação, a decisão do agente declara o efeito esperado e como pretende verificá-lo com as evidências disponíveis. Depois da ação, o adaptador devolve nova observação e resultado operacional. O runtime distingue execução do comando de cumprimento do objetivo: uma chamada pode executar corretamente e ainda não alcançar o efeito pretendido.

Na decisão seguinte, o modelo classifica o efeito anterior como confirmado, não confirmado ou incerto com base na observação atual. Só a confirmação explícita reinicia a contagem de falta de progresso; repetição e oscilação continuam sendo sinais independentes. Uma mudança superficial não reinicia automaticamente a medida de progresso da mesma etapa. Decisões anteriores a uma mudança relevante perdem validade e precisam ser reconciliadas com a observação atual.

### 3. Recuperação acumula evidência através de tentativas

O modelo recebe o histórico de expectativas, resultados e estratégias tentadas com detalhe suficiente para explicar o impasse. Repetição idêntica sem evidência nova pode ser interrompida pelo runtime; ações diferentes ainda podem fazer parte da mesma oscilação. Uma nova tentativa precisa partir de evidência atual e de uma hipótese ou objetivo de investigação identificável.

Tentativas locais são limitadas por tarefa. Ao reconhecer uma dificuldade além da sua capacidade ou ao esgotar alternativas úteis, o runtime roteia a recuperação para o modelo externo maior configurado, se disponível. A solicitação inclui objetivo, estado observado, tentativas anteriores e razões de falha. O modelo externo pode sugerir diagnóstico e próxima estratégia; as mesmas regras de ação autorizada e validação de resultado continuam valendo.

### 4. Memória de episódios preserva evidência com dados minimizados

Ao concluir uma tarefa com evidência verificável, a memória persistente registra tokens com hash do objetivo, classes de ação em sequência, efeitos observados em categorias amplas, origem conhecida da ação, domínio opcional e hash da evidência de conclusão. Ela não persiste texto bruto do objetivo, conteúdo da página ou diagnóstico livre do modelo. A memória de trabalho da tarefa pode manter a expectativa e a avaliação do efeito anterior para orientar a recuperação enquanto a tarefa está ativa.

A recuperação considera a sobreposição entre tokens do objetivo e, quando a tarefa atual já tem tentativas observáveis, a semelhança da sequência de classes de ação e efeitos categorizados. Em uma tarefa nova, sem sequência atual, a busca começa pelo objetivo. O domínio pode aumentar a relevância, mas não é condição obrigatória nem identificador suficiente. Os resultados de ações anteriores são evidência, não uma explicação causal: o modelo reavalia hipóteses diante da observação atual. Episódios completos podem conter ações anteriores sem efeito confirmado, desde que a conclusão da tarefa tenha sido verificada. Episódios sem confirmação de conclusão não são persistidos como experiências verificadas. Não se alteram pesos do modelo durante a execução.

### 5. Intervenção humana suspende a execução e preserva a tarefa

Ao detectar atividade humana relevante na aba ativa, o runtime suspende novas mutações do agente, invalida ações planejadas a partir do estado anterior e atualiza a observação. Ele mantém a tarefa, seu objetivo e o ponto de bloqueio. A origem de cada evento é registrada apenas quando conhecida; atribuição incerta permanece incerta.

O usuário pode orientar o agente pelo chat ou demonstrar uma ação na página. O agente reconcilia a intervenção com o objetivo e com o estado atual, preserva mudanças humanas e valida se a etapa bloqueada avançou antes de retomar. O fluxo de chat permite orientação durante uma tarefa ocupada, em vez de tratar toda mensagem como uma nova execução incompatível.

Orientação humana é uma nova evidência para a recuperação: ela reinicia o ciclo de escalonamento para que o modelo local possa reavaliar a tarefa com a orientação recebida. O histórico das tentativas anteriores permanece disponível para evitar repetição sem justificativa.

### 6. Pedir ajuda é uma transição explícita e recuperável

Quando estratégias locais e escalonadas não produzem um próximo passo fundamentado, o agente entra em um estado de espera por assistência, distinto de falha, cancelamento e autorização de uma ação. O pedido identifica brevemente o impedimento e solicita uma contribuição concreta. A resposta ou demonstração alimenta a tarefa existente, não inicia outra tarefa por padrão.

### 7. Retomada automática após resolução verificada

Após uma intervenção humana, o sistema reconcilia o estado atual com a etapa pendente. Enquanto houver sinais de que o usuário ainda está atuando, o agente não emite novas mutações. Quando a observação confirmar que a intervenção resolveu a etapa e não houver uma nova instrução ambígua, o agente retoma automaticamente a mesma tarefa, sem exigir um comando de devolução. Se a intervenção não puder ser relacionada ao objetivo ou deixar o próximo passo ambíguo, a tarefa permanece preservada e o agente pede somente o esclarecimento necessário.

## Risks / Trade-offs

- **Experiência recuperada pode estar errada:** conservar proveniência e nível de confirmação, recuperar por semelhança e sempre validar contra o estado atual.
- **Sinais genéricos podem ser ambíguos:** permitir ao modelo pedir observação adicional ou esclarecimento, sem declarar progresso com base em mudança superficial.
- **Intervenção pode ser atribuída à origem errada:** manter eventos de origem desconhecida e só aprender uma demonstração humana quando a sequência e o resultado forem observáveis.
- **Escalonamento pode repetir o mesmo impasse em um modelo maior:** encaminhar as tentativas anteriores e exigir uma nova estratégia ou observação que possa ser verificada.
- **Aguardar assistência pode deixar a tarefa parada:** manter um estado explícito e a conversa disponíveis para que o usuário possa intervir e depois retomar.

## Migration Plan

O runtime ativo passa a produzir o histórico necessário para recuperação e colaboração. As experiências antigas continuam úteis apenas quando seus efeitos puderem ser interpretados e validados; registros sem evidência suficiente não são promovidos automaticamente a estratégias verificadas. A reversão desativa a recuperação adaptativa e mantém o comportamento anterior sem apagar memórias existentes.
