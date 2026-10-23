## Purpose

Permite que o agente identifique falta de progresso, investigue contradições, aprenda com resultados verificados e peça ajuda a um modelo mais capaz quando a estratégia local não basta.

## ADDED Requirements

### Requirement: Comportamento agnóstico à interface
O runtime SHALL executar tarefas em interfaces web sem exigir que a página corresponda a um site, componente, seletor, papel semântico ou sequência de interação conhecida. Padrões reconhecidos SHALL ser usados como evidência auxiliar, nunca como pré-requisito para observar, raciocinar ou recuperar.

#### Scenario: Página sem rótulos semânticos
- **WHEN** uma tarefa depende de controles que não expõem nomes ou papéis ARIA confiáveis
- **THEN** o agente usa as demais evidências disponíveis da página e pode investigar a interface sem uma regra de interação específica para ela

#### Scenario: Sinais semânticos úteis estão disponíveis
- **WHEN** a página fornece relações, nomes, estados ou papéis semânticos reconhecidos
- **THEN** o agente pode usá-los junto das outras evidências sem assumir que descrevem completamente o comportamento da página

### Requirement: Expectativa explícita e reconciliação do resultado
Antes de uma ação relevante, o agente SHALL estabelecer qual efeito observável contribuiria para o objetivo atual. Após a ação, o runtime SHALL fornecer observação atual e resultado da execução para distinguir uma ação enviada de um objetivo alcançado. Falta de confirmação ou evidência conflitante SHALL manter a etapa pendente ou inconclusiva.

#### Scenario: Ação enviada sem efeito esperado
- **WHEN** o executor confirma que enviou a ação, mas a observação posterior não confirma o efeito esperado
- **THEN** o modelo declara `previous_effect` como `not_confirmed` ou `uncertain`, e o agente mantém o objetivo pendente, registra a discrepância e decide como investigar ou recuperar

#### Scenario: Mudança superficial da página
- **WHEN** a página muda mas a observação não sustenta avanço do objetivo da etapa
- **THEN** o runtime mantém a etapa pendente e não zera os sinais de falta de progresso com base somente na mudança da página

#### Scenario: Estado muda durante o planejamento
- **WHEN** uma observação posterior diverge da observação usada para planejar a ação
- **THEN** o runtime invalida a decisão obsoleta e solicita raciocínio com o estado atual antes de agir

### Requirement: Detecção e recuperação de falta de progresso
O runtime SHALL detectar repetição, oscilação entre estados ou contradição com o resultado esperado ao longo de uma etapa, sem limitar essa detecção a uma classe de componente conhecida. Antes de desistir, o agente SHALL reconsiderar as evidências e tentar uma investigação ou estratégia diferente dentro de limites definidos por tarefa.

#### Scenario: Estratégia repetida sem evidência nova
- **WHEN** o agente propõe novamente uma estratégia que já falhou no mesmo contexto sem observação ou hipótese nova
- **THEN** o runtime interrompe a repetição e solicita uma recuperação fundamentada no histórico da etapa

#### Scenario: Alternância entre estados sem avanço
- **WHEN** ações diferentes restauram alternadamente estados observados anteriormente e a etapa permanece sem progresso
- **THEN** o runtime mantém a falta de progresso associada à etapa e oferece ao modelo evidências da sequência completa

#### Scenario: Recuperação com nova evidência
- **WHEN** o modelo identifica uma hipótese testável e escolhe uma ação de investigação diferente
- **THEN** o runtime executa somente após as validações aplicáveis, observa o resultado e atualiza o diagnóstico da tarefa

#### Scenario: Limite local de recuperação atingido
- **WHEN** o modelo local esgota o orçamento de recuperação sem produzir uma estratégia fundamentada
- **THEN** o agente escala a dificuldade para um modelo maior configurado ou pede ajuda ao usuário quando tal modelo não está disponível

### Requirement: Escalonamento informado de modelo
Quando a estratégia local não conseguir conduzir a uma ação fundamentada, o runtime SHALL escalar a dificuldade para o modelo mais capaz disponível e configurado para recuperação. O contexto enviado SHALL incluir o objetivo atual, observações relevantes, expectativas, tentativas, efeitos observados e razões de falha. Toda proposta de recuperação SHALL permanecer sujeita à autorização e à validação da tarefa em curso.

#### Scenario: Modelo local precisa de diagnóstico mais capaz
- **WHEN** o runtime detecta falta de progresso persistente e um modelo maior está configurado
- **THEN** o modelo maior recebe o histórico necessário para propor uma nova interpretação ou estratégia para a etapa

#### Scenario: Modelo maior indisponível
- **WHEN** a política de recuperação indica escalonamento mas nenhum modelo maior configurado pode ser chamado
- **THEN** o agente preserva a tarefa e pede assistência ao usuário em vez de repetir tentativas ou alegar sucesso

#### Scenario: Plano escalado sem evidência de resultado
- **WHEN** o modelo maior sugere uma estratégia e a observação posterior não demonstra que ela resolveu a etapa
- **THEN** o runtime mantém a tarefa pendente e registra o novo resultado como falha ou inconclusivo

### Requirement: Memória de experiências verificadas
O agente SHALL persistir uma experiência somente após verificar a conclusão da tarefa. Para minimizar dados, a memória persistente SHALL conter tokens com hash do objetivo, classes de ação e seus efeitos observados em categorias amplas, origem conhecida, domínio opcional e hash da evidência de conclusão; SHALL NOT persistir texto bruto do objetivo, conteúdo da página ou diagnóstico livre do modelo. Uma experiência concluída poderá incluir ações anteriores cujo efeito foi não confirmado ou incerto, sem rotulá-las como soluções bem-sucedidas. Durante uma tarefa ativa, a memória de trabalho poderá conservar a expectativa e a avaliação do efeito anterior. A recuperação SHALL considerar semelhança dos tokens do objetivo e, quando houver tentativas observáveis na tarefa atual, a ordem de classes de ação e efeitos categorizados. Em uma tarefa sem tentativas ainda, a busca SHALL poder começar pelo objetivo. Correspondência de domínio poderá ajudar, mas não SHALL ser obrigatória nem suficiente. Uma memória SHALL orientar, nunca substituir, observação e verificação atuais.

#### Scenario: Recuperação de uma estratégia anterior
- **WHEN** uma nova etapa se assemelha a uma experiência anterior com resultado verificado
- **THEN** o agente considera aquela experiência como hipótese inicial e confirma que as condições atuais sustentam sua aplicação

#### Scenario: Recuperação por sequência de ações e efeitos
- **WHEN** a tarefa atual já produziu uma sequência de ações e efeitos categorizados que também aparece em episódios concluídos
- **THEN** o agente prioriza episódios com maior semelhança nessa sequência junto da semelhança do objetivo, sem exigir correspondência de domínio

#### Scenario: Hipótese de causa sem confirmação
- **WHEN** uma experiência resolve uma etapa mas não confirma a explicação causal sugerida pelo modelo
- **THEN** a memória persiste somente os efeitos observados e sua proveniência minimizada; o modelo reavalia qualquer hipótese causal com as evidências atuais, sem tratá-la como fato verificado

#### Scenario: Tarefa sem conclusão verificável
- **WHEN** a tarefa termina sem evidência que confirme sua conclusão
- **THEN** a memória persistente não grava um episódio verificado nem apresenta suas ações como soluções bem-sucedidas

#### Scenario: Padrão semântico ausente em memória transferível
- **WHEN** uma experiência relevante ocorreu em uma interface sem os mesmos papéis ou estruturas semânticas da página atual
- **THEN** o agente ainda pode recuperar os efeitos e decisões observados, sem exigir correspondência de marcação ou componente
