## Purpose

Define como o agente compara a expectativa de uma ação com o que realmente aconteceu na página, considerando efeitos relevantes, efeitos colaterais, erros e limites da evidência sem presumir sucesso por uma mudança superficial.

## ADDED Requirements

### Requirement: Expectativa observável ligada ao objetivo
Cada ação que avance uma tarefa SHALL possuir uma expectativa observável ligada ao objetivo original. A expectativa SHALL descrever um efeito verificável e não poderá ser satisfeita apenas pelo fato de o comando ter sido enviado ou executado.

#### Scenario: Preenchimento não comprova entrega
- **WHEN** uma ação altera um campo, mas a tarefa exige uma etapa posterior para produzir a entrega
- **THEN** o agente mantém a tarefa pendente e planeja a etapa seguinte fundamentada na observação atual

#### Scenario: Expectativa não repete a ação
- **WHEN** uma ação é proposta para cumprir um passo
- **THEN** o critério de verificação descreve uma consequência observável distinta da execução da própria ação

#### Scenario: Interface sem semântica padrão
- **WHEN** um controle não expõe rótulos ou semântica web padrão
- **THEN** o agente ainda avalia evidências disponíveis sem depender de regras específicas daquele site ou widget

### Requirement: Avaliação de efeito e impacto
Após uma ação ou uma mudança relevante observada, o agente SHALL comparar a expectativa com a evidência posterior e classificar se o efeito esperado foi confirmado, não observado, contradito ou permanece incerto. A avaliação SHALL distinguir o efeito sobre o objetivo de outras mudanças da página.

#### Scenario: Mudança de página sem efeito esperado
- **WHEN** a URL, DOM, foco ou imagem muda, mas a evidência não confirma a expectativa da ação
- **THEN** a tarefa permanece pendente ou incerta e nenhuma conclusão é inferida da mudança isolada

#### Scenario: Valor desfeito após perder foco
- **WHEN** a evidência posterior mostra que uma alteração anterior não persistiu após uma transição de foco ou estado
- **THEN** o agente registra a tentativa como não confirmada, investiga a transição que falhou e escolhe uma estratégia fundamentada

#### Scenario: Mudança irrelevante ou erro visível
- **WHEN** a página muda sem contribuir para o objetivo ou apresenta um erro
- **THEN** a avaliação registra o impacto como irrelevante ou contraditório e mantém o objetivo sem conclusão

#### Scenario: Efeito parcial após erro operacional
- **WHEN** a execução reporta erro, mas a observação mostra que parte do efeito ocorreu
- **THEN** o runtime preserva ambas as evidências e impede repetição cega ou conclusão automática

### Requirement: Evidência atual e correlacionada
Toda avaliação SHALL referenciar evidência da tarefa, aba, observação e expectativa correspondentes. Evidência obsoleta, de outra aba ou de uma observação anterior à ação SHALL ser rejeitada como confirmação do efeito atual.

#### Scenario: Avaliação atrasada
- **WHEN** a página ou geração da tarefa muda antes de uma resposta de avaliação chegar
- **THEN** o runtime descarta a resposta obsoleta e solicita avaliação da observação atual

#### Scenario: Observação de outra aba
- **WHEN** uma avaliação cita conteúdo capturado em uma aba diferente da que executou a ação
- **THEN** a avaliação não confirma o efeito e o runtime reconcilia a aba correta

#### Scenario: Evidência sem suporte
- **WHEN** a avaliação cita elemento, texto ou alteração que não consta da observação referenciada
- **THEN** o resultado é inválido ou incerto e não avança a tarefa

### Requirement: Interpretação visual por modelo de raciocínio
Quando a confirmação depender de imagem, a imagem original da observação SHALL ser interpretada por um modelo com capacidade efetiva de entrada visual e raciocínio sobre a expectativa e o objetivo. Triagem, localização de controles ou descrição auxiliar de imagem não substituem essa avaliação.

#### Scenario: Avaliação visual disponível
- **WHEN** evidências visuais são necessárias para decidir se o efeito esperado ocorreu
- **THEN** o runtime encaminha a imagem e o contexto da expectativa a um modelo de raciocínio com entrada visual efetiva

#### Scenario: Grounding visual auxiliar
- **WHEN** um modelo auxiliar identifica controles ou coordenadas na imagem
- **THEN** essa saída pode orientar uma ação, mas não confirma sozinha o efeito nem a conclusão da tarefa

#### Scenario: Avaliação visual indisponível
- **WHEN** não há modelo configurado com capacidade visual e de raciocínio necessária
- **THEN** o efeito permanece incerto e segue para escalonamento ou recuperação sem ser promovido a sucesso
