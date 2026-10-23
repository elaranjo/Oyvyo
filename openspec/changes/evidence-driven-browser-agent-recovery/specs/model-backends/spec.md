## ADDED Requirements

### Requirement: Capacidades efetivas para interpretação visual
O sistema SHALL determinar a capacidade visual aplicável a partir do contrato/configuração efetiva do modelo e de sua disponibilidade, nunca apenas do nome do provider ou modelo. Uma resposta usada para confirmar um efeito visual SHALL ser produzida por um modelo que recebe a imagem original e consegue raciocinar sobre o objetivo e a expectativa.

#### Scenario: Modelo apenas textual
- **WHEN** o modelo selecionado não aceita imagem no contrato ativo
- **THEN** o runtime não o apresenta como verificador visual e encaminha a incerteza para outra opção ou recuperação

#### Scenario: Capacidade visual declarada mas provider indisponível
- **WHEN** a configuração declara entrada visual, mas a chamada não pode ser realizada
- **THEN** o erro de capacidade/transporte fica explícito e nenhum efeito visual é confirmado

#### Scenario: Modelo visual recebe contexto suficiente
- **WHEN** a verificação depende de screenshot
- **THEN** a chamada inclui a imagem real, o objetivo original, a expectativa, a ação tentada e observações correlacionadas necessárias para avaliar o efeito

### Requirement: Escalonamento entre modelos preserva a tarefa
O roteamento SHALL permitir que o runtime escale de raciocínio local para o modelo de raciocínio maior configurado quando a saída local for inválida, inconclusiva sem próximo passo ou incapaz de resolver o bloqueio. O escalonamento SHALL preservar a identidade da tarefa, objetivo, evidências e tentativas, e retornar erros explícitos à política de recuperação.

#### Scenario: Escalonamento de raciocínio textual
- **WHEN** o avaliador local não fornece uma decisão fundamentada e há um modelo maior configurado
- **THEN** o sistema solicita uma avaliação ao modelo maior com o checkpoint da mesma tarefa

#### Scenario: Escalonamento de raciocínio visual
- **WHEN** a decisão pendente depende da imagem e o modelo local não consegue resolvê-la
- **THEN** o sistema roteia a imagem original para o modelo externo configurado com capacidade visual efetiva

#### Scenario: Provider externo falha
- **WHEN** o provider externo retorna erro de autenticação, capacidade, transporte ou resposta inválida
- **THEN** o backend retorna falha tipada ao runtime sem simular sucesso nem iniciar repetição ilimitada

### Requirement: Triagem e grounding não substituem verificação
Saídas de triagem, timing, localização de controles ou grounding visual SHALL ser diferenciadas de uma conclusão de raciocínio sobre efeito e objetivo. Esses sinais podem orientar uma ação ou selecionar o avaliador, mas somente evidência avaliada pelo contrato de raciocínio correspondente pode confirmar efeito ou entrega.

#### Scenario: Triagem Laya
- **WHEN** Laya indica que uma mudança parece relevante ou que uma avaliação adicional é necessária
- **THEN** o runtime usa a resposta como sinal consultivo e encaminha a evidência para raciocínio/verificação antes de avançar

#### Scenario: Grounding local de imagem
- **WHEN** um modelo local aponta coordenadas ou elementos visuais para uma ação
- **THEN** o runtime pode usar o grounding para executar a ação autorizada, mas solicita avaliação separada do resultado

#### Scenario: Resposta auxiliar contraditória
- **WHEN** a triagem ou grounding contradiz a observação estrutural ou a avaliação de raciocínio
- **THEN** a tarefa permanece incerta e o runtime coleta ou escala evidência sem promover a saída auxiliar a sucesso
