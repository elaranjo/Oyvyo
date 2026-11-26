# agent-effect-verification Specification

## Purpose

Definir verificação fundamentada das consequências de ações e alterações externas, separando efeito esperado, impacto no objetivo e evidência insuficiente para orientar continuidade e recuperação.

## Requirements

### Requirement: Expectativa observável por ação
O agente SHALL associar a cada ação uma expectativa observável vinculada ao objetivo e ao passo antes da execução. Sucesso operacional, mudança observada e satisfação dessa expectativa SHALL permanecer distintos.

#### Scenario: Comando enviado sem efeito confirmado
- **WHEN** uma ação é enviada com sucesso mas a evidência posterior não confirma a expectativa
- **THEN** o agente registra o resultado operacional sem concluir o passo dependente

#### Scenario: Expectativa insuficiente
- **WHEN** a expectativa apenas repete o comando sem descrever seu resultado observável
- **THEN** o agente corrige o planejamento antes de usar essa expectativa como critério de progresso

### Requirement: Avaliação independente de efeito e impacto
O agente SHALL avaliar separadamente se o efeito esperado foi confirmado, não confirmado ou permanece incerto, e se a alteração não impede o trabalho, exige adaptação, evidencia erro ou permanece incerta. Cada avaliação SHALL referenciar evidências atuais e limitações conhecidas.

#### Scenario: Alteração irrelevante
- **WHEN** a página muda por uma causa que não afeta o trabalho e o efeito esperado continua ausente
- **THEN** a avaliação registra impacto não impeditivo e efeito não confirmado, sem avançar o passo por causa da mudança

#### Scenario: Evidência incompleta
- **WHEN** a observação não permite verificar o efeito
- **THEN** o agente registra incerteza e investiga sem converter ausência de evidência em sucesso ou falha comprovada

#### Scenario: Erro visível depois de uma ação
- **WHEN** a observação mostra que a ação levou a um erro incompatível com a expectativa
- **THEN** a avaliação registra o erro e encaminha adaptação ou recuperação fundamentada

### Requirement: Verificação independente de navegação
O agente SHALL verificar consequências após ações relevantes com ou sem mudança de página, navegação ou alteração de URL, e SHALL reconciliar alterações externas relevantes antes de executar ações dependentes. Esperas por estabilização SHALL ser limitadas e não contar como progresso por si só.

#### Scenario: Ausência de mudança
- **WHEN** uma ação termina sem alteração observável
- **THEN** o agente verifica sua expectativa e decide investigar, adaptar ou continuar a partir da evidência disponível

#### Scenario: Navegação inesperada
- **WHEN** a página navega para um estado diferente do esperado
- **THEN** o agente avalia o impacto desse estado no objetivo antes de continuar

#### Scenario: Página continuamente dinâmica
- **WHEN** alterações contínuas impedem uma estabilização global
- **THEN** o agente obtém observação dentro de prazo limitado e explicita a instabilidade que afeta a avaliação

### Requirement: Triagem estruturada e interpretação visual
A triagem SHALL operar sobre dados textuais ou estruturados. A verificação de uma imagem SHALL enviar o frame real diretamente a um modelo com capacidade efetiva de visão e raciocínio; Laya e modelos apenas textuais SHALL NOT ser tratados como verificadores visuais. Evidência visual auxiliar pode orientar a análise, mas não substitui o julgamento do modelo sobre a imagem original. Baixa confiança, contradição ou indisponibilidade da triagem SHALL encaminhar investigação ou avaliação disponível, sem implicar sucesso ou necessidade humana.

#### Scenario: Triagem inconclusiva
- **WHEN** a triagem apresenta baixa confiança ou perde informação relevante
- **THEN** o agente busca evidência ou avaliação adicional preservando a expectativa pendente

#### Scenario: Modelo local apenas textual
- **WHEN** o modelo local de raciocínio recebe somente uma descrição produzida por ferramenta visual e não consegue analisar imagens
- **THEN** essa descrição pode auxiliar a triagem, mas não confirma o efeito visual; o sistema envia o frame original a um modelo com raciocínio visual ou mantém a avaliação incerta

#### Scenario: Avaliador visual raciocina sobre o frame
- **WHEN** uma decisão de efeito depende da interpretação de uma captura de tela
- **THEN** um modelo local ou externo com capacidade efetiva de visão e raciocínio recebe o frame original, a expectativa e o contexto da observação e retorna avaliação vinculada a essa evidência

#### Scenario: Evidências contraditórias
- **WHEN** descrições estruturadas e visuais divergem sobre o efeito esperado
- **THEN** o agente mantém a avaliação inconclusiva até reconciliar a divergência ou escalar a análise

### Requirement: Validade temporal e proveniência da avaliação
Toda avaliação SHALL identificar tarefa, revisão do objetivo, ação e observações utilizadas. Avaliações incompatíveis com o estado atual SHALL ser invalidadas antes de afetar progresso ou ações. A origem desconhecida de uma alteração SHALL permanecer desconhecida até haver evidência adicional.

#### Scenario: Resposta antiga de modelo
- **WHEN** um modelo responde após intervenção ou navegação que invalidou sua observação
- **THEN** a resposta não conclui passos nem autoriza ações e o agente reobserva o estado atual

#### Scenario: Captura visual inconsistente
- **WHEN** o estado muda entre a observação estruturada e a captura visual
- **THEN** o agente rejeita a associação inconsistente ou registra explicitamente sua limitação antes de avaliar

### Requirement: Aprendizado condicionado a evidência
O agente SHALL usar hipóteses e resultados anteriores para evitar repetição sem nova informação. Memórias persistidas SHALL ser sanitizadas e distinguir hipótese, resultado de ação e sucesso verificado da tarefa; SHALL NOT armazenar screenshots ou conteúdo bruto de páginas e formulários como aprendizado.

#### Scenario: Estratégia refutada
- **WHEN** uma estratégia já falhou sob evidência equivalente
- **THEN** o agente investiga outra hipótese ou justifica uma nova tentativa com informação relevante, dentro dos limites

#### Scenario: Memória recuperada em outra página
- **WHEN** uma experiência anterior parece aplicável
- **THEN** ela orienta uma hipótese a verificar e não substitui observação, autorização ou confirmação do resultado atual

#### Scenario: Intervenção que resolve um bloqueio
- **WHEN** uma ação humana altera o estado e seu efeito é confirmado
- **THEN** o agente pode registrar experiência sanitizada com proveniência humana, sem marcar a tarefa inteira como concluída antes de verificar seu objetivo

### Requirement: Expectativa tipada vinculada à observação
A expectativa SHALL usar proposta fechada de sujeito e predicado observável validada pelo host. O ator SHALL preencher tarefa/perfil/aba/janela/revisão/geração/fingerprint e ID da ação somente após validação e revalidar antes da admissão. Autoridade proposta pelo modelo, predicado ausente, sujeito obsoleto/ambíguo, propriedade não observável, destino não autorizado ou referência privada ausente SHALL impedir despacho. Texto livre SHALL NOT ser convertido implicitamente em predicado confiável. Satisfazer o predicado SHALL NOT substituir avaliação independente correlacionada de efeito/impacto ou conclusão do objetivo.

#### Scenario: Proposta tipada sem autoridade inventada
- **WHEN** o modelo propõe sujeito/predicado e inclui identidade de tarefa, ação ou observação
- **THEN** o ator recusa o schema sem conceder execução nem alocar uma tentativa autorizada

#### Scenario: Referência protegida ou pré-condição insuficiente
- **WHEN** o predicado depende de valor protegido indisponível ou condição não observável no contexto vigente
- **THEN** o runtime requer contexto ou reentrada pertinente sem persistir o valor bruto nem inventar um predicado substituto
