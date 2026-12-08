## MODIFIED Requirements

### Requirement: Compatibilidade efetiva por anexo
Para cada arquivo, o sistema SHALL determinar automaticamente a representação necessária ao pedido, verificar capacidades e selecionar uma rota elegível do provedor atual. O modelo configurado SHALL ser preferido quando suficiente. Outro modelo já disponível no mesmo provedor e endpoint pode ser usado para a leitura dentro das permissões aplicáveis e sem alterar configurações globais. A identificação comercial sozinha é insuficiente. O sistema SHALL distinguir capacidade comprovada, incompatibilidade, verificação inconclusiva e impedimento por autorização. Nenhum conteúdo do usuário SHALL ser enviado antes de validar a capacidade, a representação e a autorização efetivas.

#### Scenario: PDF legível por um modelo textual
- **WHEN** o prazo solicitado consta no texto extraível da segunda página de um PDF e o modelo atual consegue processar texto
- **THEN** o agente usa texto extraído com origem e página, sem intervenção técnica do usuário nem envio de pixels desnecessários

#### Scenario: PDF digitalizado e imagem
- **WHEN** o pedido depende de um gráfico, de uma foto ou de pixels em uma página de PDF, inclusive um PDF que também contém texto
- **THEN** o Oyvyo seleciona automaticamente leitura visual comprovada do arquivo ou da página pertinente, ou PDF nativo quando o adaptador comprova a cobertura necessária
- **AND** se o modelo preferido for apenas textual e houver um leitor visual elegível no provedor atual, o pedido usa esse leitor e preserva o Controller e o Action configurados

#### Scenario: Provedor atual sem capacidade suficiente
- **WHEN** o gráfico solicitado exige interpretação visual e nenhum modelo utilizável do provedor atual oferece essa leitura
- **THEN** o agente identifica o arquivo, explica que precisa de leitura de imagens e orienta o usuário a buscar um modelo compatível
- **AND** preserva o pedido e o arquivo para nova tentativa, sem transmitir a outro provedor nem declarar que leu o gráfico

#### Scenario: Prova ausente ou falha de conexão
- **WHEN** falta evidência vigente ou a verificação encontra timeout, indisponibilidade ou credencial inválida
- **THEN** o sistema tenta obter prova sintética automaticamente dentro de um orçamento limitado e explica a falha específica quando não puder concluir
- **AND** uma falha de conexão não é apresentada como incapacidade comprovada do modelo

#### Scenario: Mudança de modelo ou revisão da permissão
- **WHEN** o usuário altera o modelo, endpoint, perfil ou permissão durante a preparação ou antes da retomada
- **THEN** o Oyvyo descarta resultados obsoletos e reavalia a rota automaticamente antes de expor conteúdo ao destino vigente

### Requirement: Destino e autorização do conteúdo anexado
O sistema SHALL identificar o destino real e a representação, obter autorização correspondente e aplicá-la também aos derivados entregues ao Controller ou outro consumidor. Uma prova de capacidade SHALL usar material sintético. O sistema SHALL reutilizar autorização ainda válida apenas para os arquivos, finalidade e destino cobertos. A escolha automática de leitor SHALL respeitar o provedor atual. Permissões de screenshot, leitura e upload a sites SHALL permanecer independentes.

#### Scenario: Ollama com destino de processamento incerto
- **WHEN** o endpoint Ollama é loopback e o local de processamento do modelo é desconhecido ou remoto
- **THEN** a interface informa a condição antes da autorização e a entrega do texto, imagem ou PDF segue a política para exposição potencialmente remota

#### Scenario: Consentimento recusado
- **WHEN** o usuário recusa compartilhar o arquivo com o destino apresentado
- **THEN** nenhum conteúdo ou derivado é transmitido por outra rota para contornar a recusa, inclusive para classificar intenção ou resumir histórico

#### Scenario: Leitor com destino diferente do já autorizado
- **WHEN** a rota escolhida para o gráfico envolve um modelo ou representação fora do escopo autorizado
- **THEN** o Oyvyo apresenta o destino e solicita somente a decisão sobre compartilhamento antes da entrega, sem exigir que o usuário configure ou teste o modelo
