## ADDED Requirements

### Requirement: Reconciliação proativa da entrega
O runtime SHALL reavaliar o objetivo e a entrega solicitada pelo usuário após cada efeito relevante verificado e sempre que uma observação atual fornecer evidência material para a decisão, sem depender de o planejador propor uma ação `finish`. A avaliação SHALL distinguir `complete`, `pending` e `uncertain`, identificar evidências vinculadas à observação atual e considerar o trabalho ainda exigido pelo objetivo. Mudança de página, comando enviado, campo preenchido ou efeito operacional SHALL NOT provar conclusão por si só.

#### Scenario: Passo parcial sem entrega
- **WHEN** a página mostra que uma parte da tarefa ocorreu, mas a entrega solicitada ainda depende de outra ação segura sustentada pelo objetivo e pela observação
- **THEN** o runtime mantém a tarefa pendente, solicita o próximo passo fundamentado e não abre assistência humana por esse motivo isolado

#### Scenario: Entrega visível sem proposta de conclusão
- **WHEN** a observação atual comprova a entrega pedida, mesmo que o planejador proponha continuar ou não proponha `finish`
- **THEN** o runtime reconhece a entrega de forma independente, interrompe ações desnecessárias e conclui com evidências da observação

#### Scenario: Alteração sem evidência de entrega
- **WHEN** a página ou URL muda, mas a observação não comprova que a entrega foi alcançada
- **THEN** o runtime não trata a mudança como progresso suficiente nem conclui; ele continua a avaliação ou investigação a partir do objetivo pendente

#### Scenario: Busca solicitada apenas como resultados
- **WHEN** o usuário pediu apenas abrir resultados e a observação confirma resultados correspondentes
- **THEN** o runtime pode concluir sem inventar uma obrigação de relatório

#### Scenario: Pesquisa também exige resposta
- **WHEN** o usuário também pediu uma resposta ou síntese
- **THEN** a existência de resultados não basta; a tarefa permanece pendente até que a resposta seja produzida e sustentada por evidências observadas

#### Scenario: Evidência visual necessária para a entrega
- **WHEN** a conclusão depende de interpretar pixels ou conteúdo visual não verificável por evidência textual/estruturada
- **THEN** o runtime encaminha a imagem atual e o objetivo a um modelo com capacidade efetiva de visão e raciocínio; triagem Laya ou descrição textual auxiliar não confirma a entrega visual

#### Scenario: Avaliação inconclusiva
- **WHEN** os dados atuais não permitem decidir se a entrega foi alcançada
- **THEN** o runtime mantém a tarefa aberta e tenta observação ou análise adicional disponível, inclusive escalonamento adequado, sem converter incerteza em conclusão ou pedido imediato de ajuda

### Requirement: Repetição sem progresso exige diagnóstico
Antes de executar uma ação equivalente já tentada sobre evidência materialmente inalterada, o runtime SHALL interromper a repetição automática e acionar diagnóstico e recuperação com o objetivo, as expectativas, as observações e os resultados anteriores da mesma tarefa. Uma nova execução equivalente só SHALL ser autorizada quando evidência nova ou justificativa verificável explicar por que a tentativa pode produzir resultado diferente. Repetição detectada SHALL NOT ser tratada isoladamente como prova de que apenas o usuário pode resolver a tarefa.

#### Scenario: Mesma ação e mesmo estado
- **WHEN** o planejador propõe novamente uma ação equivalente e nenhuma evidência material nova surgiu desde a tentativa anterior
- **THEN** o runtime não reexecuta a ação, solicita uma análise da falha e procura uma estratégia ou observação diferente dentro dos limites

#### Scenario: Ação igual com estado novo
- **WHEN** o estado ou a evidência relevante mudou e a justificativa atual explica por que repetir uma ação equivalente é adequado
- **THEN** o runtime pode autorizar a nova tentativa e verifica seu efeito separadamente

#### Scenario: Estratégia local sem próximo passo
- **WHEN** o raciocínio local não produz diagnóstico ou próxima ação fundamentada após detectar repetição
- **THEN** o runtime escala o mesmo objetivo e histórico para o modelo externo configurado e adequado antes de considerar assistência, se esse modelo estiver disponível

#### Scenario: Recuperação ainda oferece caminho seguro
- **WHEN** a avaliação encontra uma investigação ou ação segura sustentada por evidências atuais
- **THEN** o runtime continua a tarefa pela recuperação em vez de desistir ou pedir ajuda

#### Scenario: Assistência realmente necessária
- **WHEN** a política central confirma dependência exclusiva de informação humana ou esgotamento da recuperação fundamentada e do escalonamento adequado
- **THEN** o runtime solicita a contribuição específica necessária, preservando objetivo, histórico e estado para retomada da mesma tarefa
