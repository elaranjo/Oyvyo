## MODIFIED Requirements

### Requirement: Destino e autorização do conteúdo anexado
Ao enviar um pedido com um arquivo selecionado, o usuário SHALL autorizar seu uso pelo agente naquela conversa ou tarefa com o provedor e endpoint configurados. O primeiro uso, as mensagens subsequentes, a retomada e a seleção automática de modelo elegível no mesmo destino SHALL ocorrer sem diálogo de compartilhamento do documento. Selecionar, cancelar ou retirar um arquivo antes de enviar SHALL manter seu conteúdo local. O sistema SHALL validar o escopo de cada entrega de material bruto e derivado, permitir inspecionar o destino e usar material sintético para verificar capacidade. Ações no site, upload e captura de tela SHALL conservar suas permissões próprias.

#### Scenario: Ollama com destino de processamento incerto
- **WHEN** o endpoint Ollama é loopback e o local de processamento do modelo é desconhecido ou remoto
- **THEN** a informação de destino está disponível no compositor, a entrega segue a política de exposição potencialmente remota e o envio do pedido basta para o uso permitido

#### Scenario: Consentimento recusado
- **WHEN** o usuário cancela a seleção, retira o anexo antes do envio ou uma política vigente impede o compartilhamento
- **THEN** nenhum conteúdo ou derivado do arquivo é transmitido por esse pedido ou por uma rota alternativa

#### Scenario: Leitor com destino diferente do já autorizado
- **WHEN** uma página exige um modelo visual diferente do Controller no mesmo provedor e endpoint autorizados
- **THEN** o agente verifica a capacidade, usa o leitor elegível e entrega ao Controller somente os dados necessários, com zero diálogos de compartilhamento
- **AND** o agente nunca muda automaticamente de provedor ou endpoint para contornar uma limitação

#### Scenario: Mudança explícita de provedor
- **WHEN** o usuário muda de provedor ou endpoint com uma leitura pendente ou um arquivo já incorporado
- **THEN** o trabalho antigo perde a autorização de entrega ao novo destino e a troca por si só não transmite material
- **AND** um novo pedido do usuário que use a fonte pode aproveitar o novo destino configurado, sujeito à política vigente, sem exigir outro anexo ou caixa de confirmação
