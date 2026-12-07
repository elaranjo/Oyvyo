## ADDED Requirements

### Requirement: Compatibilidade efetiva por anexo
O sistema SHALL informar antes do envio, por anexo e para o provedor, endpoint e modelo selecionados, se a combinação de adaptador, modelo e representação permite texto, interpretação visual ou PDF nativo. SHALL distinguir capacidade comprovada, incompatibilidade conhecida, capacidade desconhecida e impedimento por autorização. Validade e compatibilidade SHALL ser verificadas novamente antes da transmissão. A identificação comercial do modelo sozinha é insuficiente.

#### Scenario: PDF legível por um modelo textual
- **WHEN** o modelo tem capacidade textual efetiva e existe texto extraível em um PDF
- **THEN** o compositor oferece leitura do texto extraído, identifica a limitação para elementos visuais e o adaptador envia somente a representação autorizada

#### Scenario: PDF digitalizado e imagem
- **WHEN** uma tarefa requer pixels de um PDF digitalizado ou de uma fotografia
- **THEN** o agente usa páginas renderizadas ou a imagem com capacidade visual efetiva, ou PDF nativo com cobertura visual comprovada quando aplicável
- **AND** se nenhuma rota elegível estiver disponível, a interface indica o motivo e permite escolher um modelo compatível, fornecer o dado em texto ou retirar o item

#### Scenario: Prova ausente ou falha de conexão
- **WHEN** o adaptador não tem evidência vigente, ou autenticação, indisponibilidade ou timeout impedem a verificação
- **THEN** a interface informa que não foi possível verificar, apresenta o motivo disponível e impede a entrega daquela representação até a resolução

#### Scenario: Mudança de modelo ou revisão da permissão
- **WHEN** a configuração do provedor, endpoint, modelo, perfil ou autorização muda entre a preparação e o despacho
- **THEN** o sistema invalida a decisão anterior e recalcula a compatibilidade e a autorização antes de expor qualquer parte do anexo

### Requirement: Destino e autorização do conteúdo anexado
O sistema SHALL identificar o destino e o tipo de conteúdo a transmitir, obter autorização correspondente e aplicá-la a todas as chamadas com dados derivados do arquivo. Uma prova de capacidade SHALL usar material sintético. Uma permissão de screenshot SHALL NOT autorizar anexos e a seleção de um arquivo SHALL NOT autorizar troca automática de provedor nem upload a um site.

#### Scenario: Ollama com destino de processamento incerto
- **WHEN** o endpoint Ollama é loopback e o local de processamento do modelo é desconhecido ou remoto
- **THEN** a interface informa a condição antes da autorização e a entrega do texto, imagem ou PDF segue a política para exposição potencialmente remota

#### Scenario: Consentimento recusado
- **WHEN** o usuário recusa compartilhar o arquivo com o destino apresentado
- **THEN** nenhum conteúdo ou derivado do arquivo é transmitido a esse ou a outro provedor, inclusive para classificar a intenção ou resumir o histórico
