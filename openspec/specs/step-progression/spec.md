# step-progression Specification

## Purpose
Garante que planos multi-etapas avancem com base em evidências observáveis, sem repetir ações já concluídas ou encerrar prematuramente.

## Requirements

### Requirement: Avanço baseado em evidência
O runtime SHALL associar cada resultado ao passo ativo e avançar para o próximo passo somente quando o critério do passo tiver sido confirmado ou quando o modelo fornecer uma conclusão informativa válida.

#### Scenario: Busca submetida
- **WHEN** uma submissão altera a URL, o DOM ou o conteúdo observável da busca
- **THEN** o passo de pesquisa é marcado como concluído e a próxima decisão recebe a página e os IDs visuais renovados

### Requirement: Repetição recuperável
Quando o modelo retornar comandos de um passo já concluído, o runtime SHALL rejeitar a repetição, registrar o motivo e pedir exclusivamente o próximo passo pendente antes de consumir o limite terminal.

#### Scenario: Modelo repete o passo um
- **WHEN** o passo um já tem resultado confirmado e a resposta seguinte informa `currentStep=1` ou comandos equivalentes
- **THEN** nenhum comando repetido é executado e o prompt seguinte exige `currentStep=2`

### Requirement: Conclusão de resumo
Um passo que exige apenas leitura ou resumo SHALL poder ser concluído sem comando de interação, desde que o contexto contenha conteúdo suficiente e a resposta final entregue o resultado solicitado.

#### Scenario: Resumo após navegação
- **WHEN** o terceiro resultado foi aberto e há conteúdo textual observável
- **THEN** o agente produz o resumo e encerra com sucesso
