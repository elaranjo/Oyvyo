## ADDED Requirements

### Requirement: Estado avançado de abas é publicado de forma atômica
O gerenciador SHALL publicar, junto ao estado básico existente, fixação, mute, atividade de áudio, grupo, posição e janela de cada aba, de modo que listas e barras não observem combinações parciais durante uma operação.

#### Scenario: Atualização de áudio
- **WHEN** uma aba começa ou termina de produzir áudio
- **THEN** o snapshot seguinte contém o novo estado de áudio sem alterar indevidamente URL, título, favicon ou seleção

#### Scenario: Operação de grupo
- **WHEN** abas são movidas ou reordenadas em um grupo
- **THEN** observadores recebem uma ordem e associação de grupo consistentes em uma única atualização lógica

#### Scenario: Transferência entre janelas
- **WHEN** uma aba é movida para outra janela
- **THEN** ela deixa o snapshot da origem e aparece uma única vez no snapshot do destino com identidade e conteúdo preservados

### Requirement: Metadados avançados participam da persistência de sessão
Fixação, mute, grupos, ordem e janela SHALL ser incluídos no estado restaurável da sessão, enquanto indicadores transitórios como reprodução atual não SHALL ser restaurados como atividade real.

#### Scenario: Reinício com abas organizadas
- **WHEN** uma sessão com abas fixadas, silenciadas e agrupadas é restaurada
- **THEN** a organização, a ordem e os estados persistíveis reaparecem sem duplicar abas

#### Scenario: Estado transitório de áudio
- **WHEN** uma aba estava reproduzindo áudio no momento do encerramento
- **THEN** a sessão restaurada não a marca como produzindo áudio até que o conteúdo realmente reproduza novamente

#### Scenario: Formato anterior de sessão
- **WHEN** um estado de sessão sem os novos campos é carregado
- **THEN** valores padrão compatíveis são aplicados e as abas existentes continuam restauráveis

### Requirement: Operações em lote preservam consistência do runtime
Operações avançadas SHALL validar todas as abas alvo antes de mutar o conjunto e SHALL manter aba ativa, BrowserView e integração agêntica apontando para um alvo existente após conclusão ou falha.

#### Scenario: Alvo inválido em operação
- **WHEN** uma operação referencia aba ou janela que já não existe
- **THEN** a operação reporta falha sem deixar ordem, grupo ou seleção parcialmente atualizados

#### Scenario: Aba ativa fechada em lote
- **WHEN** uma operação em lote fecha a aba ativa mas deixa outras abas na janela
- **THEN** uma aba restante previsível é ativada e o runtime agêntico é sincronizado com ela

#### Scenario: Aba preservada em operação
- **WHEN** uma operação em lote mantém a aba ativa
- **THEN** seu BrowserView e foco permanecem ativos sem recarregamento desnecessário
