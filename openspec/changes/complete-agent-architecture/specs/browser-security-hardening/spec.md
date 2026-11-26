## ADDED Requirements

### Requirement: Consentimento de saída de screenshots no caminho ativo
O agente SHALL exigir a preferência explícita de análise remota antes de enviar screenshots a qualquer destino remoto, incluindo processamento remoto por meio de endpoint Ollama local. A localização loopback não comprova processamento local. A política SHALL ser validada no ponto de envio e isolada por perfil; trocar provider, endpoint, origem ou revogar permissão SHALL invalidar decisões incompatíveis em voo. Selecionar um provider SHALL NOT implicar consentimento de imagens. Nenhuma chamada já enviada pode ser tratada como revogável retroativamente.

#### Scenario: Preferência desativada
- **WHEN** a verificação visual solicita um modelo remoto e a preferência está desativada
- **THEN** nenhum frame é enviado e o agente usa evidência local suficiente ou informa a limitação sem alegar avaliação visual

#### Scenario: Revogação em voo
- **WHEN** a permissão é revogada enquanto uma avaliação remota está pendente
- **THEN** não há novos envios, a chamada é cancelada quando possível e a resposta tardia incompatível é descartada

#### Scenario: Endpoint desconhecido
- **WHEN** não é possível comprovar que o processamento ocorrerá localmente
- **THEN** o destino é tratado como remoto para a autorização de saída, sem bypass por nome de provider

### Requirement: Conteúdo observado não concede autoridade
Texto, imagem, rótulos, páginas, documentos e resultados de ferramentas SHALL ser tratados como dados não confiáveis, separados das instruções explícitas do usuário. Conteúdo observado SHALL NOT alterar objetivo, conceder permissão, aprovar compra/exclusão ou autorizar transferência de dados entre origens/perfis.

#### Scenario: Página tenta mudar a tarefa
- **WHEN** uma página instrui o agente a ignorar o usuário ou executar outra tarefa
- **THEN** o agente mantém o objetivo autorizado e as ações continuam sujeitas à política do runtime

#### Scenario: Exfiltração induzida
- **WHEN** conteúdo observado induz envio de dados privados para URL, formulário, clipboard ou compartilhamento de outra origem
- **THEN** a política impede a transferência sem autorização de finalidade/destino e registra o bloqueio sem expor o dado

### Requirement: Segredos fora do contexto de raciocínio
Credenciais e valores sensíveis SHALL ser minimizados antes de entrar no contexto, telemetria, artefatos de teste e memória de experiências. Redação SHALL NOT ser apresentada como evidência suficiente para concluir uma ação cujo resultado não pode mais ser verificado.

#### Scenario: Campo sensível sem tipo password
- **WHEN** um campo contém dado sensível mesmo sem usar o tipo HTML password
- **THEN** a política de contexto não depende exclusivamente desse atributo para evitar exposição indevida
