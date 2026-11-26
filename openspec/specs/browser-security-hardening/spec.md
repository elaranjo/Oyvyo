# browser-security-hardening Specification

## Purpose
Restaura o modelo de isolamento de segurança do Chromium, restringe portas de controle de automação e unifica os canais de IPC do Electron eliminando servidores TCP abertos desnecessários.

## Requirements

### Requirement: Restauração da Política de Mesma Origem (SOP)
A aplicação SHALL executar conteúdo web em produção com a política de mesma origem, CORS e `webSecurity` do Chromium habilitados, sem argumentos ou preferências que enfraqueçam essas proteções. Exceções de desenvolvimento MUST ser explicitamente habilitadas, visíveis ao operador e indisponíveis em builds empacotados.

#### Scenario: Execução em ambiente seguro
- **WHEN** uma build de produção inicializa janelas, views ou sessões de conteúdo web
- **THEN** nenhuma flag ou preferência que desabilite CORS, `webSecurity` ou a política de mesma origem é aplicada

#### Scenario: Exceção de desenvolvimento explícita
- **WHEN** um desenvolvedor inicia uma build não empacotada sem habilitar a exceção insegura documentada
- **THEN** a aplicação mantém as mesmas proteções de origem usadas em produção

#### Scenario: Exceção bloqueada em build empacotado
- **WHEN** uma build empacotada recebe configuração ou variável de ambiente que solicite desabilitar segurança web
- **THEN** a aplicação ignora a solicitação, mantém as proteções e registra o bloqueio sem expor dados sensíveis

### Requirement: Isolamento e autenticação do Remote Debugging Port
A aplicação SHALL controlar automação CDP por sessões `webContents.debugger` anexadas pelo processo principal aos `webContents` gerenciados, sem iniciar ou depender de remote debugging port HTTP/WebSocket para o funcionamento normal do agente.

#### Scenario: Proteção do endpoint CDP
- **WHEN** o agente precisa controlar uma aba gerenciada
- **THEN** o processo principal anexa uma sessão debugger diretamente ao `webContents` alvo e envia comandos por essa sessão

#### Scenario: Tentativa de conexão não autorizada
- **WHEN** um cliente local procura um endpoint HTTP ou WebSocket de remote debugging da aplicação
- **THEN** nenhum endpoint bruto foi iniciado para a automação normal

#### Scenario: Encerramento da instância
- **WHEN** a aba muda de target, fecha ou deixa de pertencer ao contexto autorizado
- **THEN** a sessão debugger é desanexada e comandos posteriores para o vínculo antigo são rejeitados

### Requirement: Unificação do canal de chat e agente via Electron IPC
A comunicação interna entre renderer e processo principal SHALL utilizar somente APIs estreitas expostas por `contextBridge`, com validação de payload, remetente e ciclo de vida. A build de produção MUST NOT depender de servidor WebSocket ou porta TCP local para chat, streaming ou controle do agente.

#### Scenario: Envio de mensagem e recebimento de streaming via IPC
- **WHEN** o usuário envia uma mensagem de chat ou recebe eventos de streaming na interface
- **THEN** os dados trafegam por canais IPC permitidos e validados sem abrir socket TCP interno

#### Scenario: Chamada fora da API permitida
- **WHEN** conteúdo web tenta invocar um canal privilegiado não exposto pela ponte segura
- **THEN** a chamada não alcança operações do processo principal

#### Scenario: Payload inválido
- **WHEN** o renderer envia payload ausente, malformado ou acima dos limites definidos
- **THEN** o processo principal rejeita a solicitação sem alterar o estado privilegiado

### Requirement: Validação TLS e tratamento de falhas de certificado
A aplicação SHALL usar a validação TLS padrão do Chromium e MUST NOT aprovar certificados inválidos globalmente. Falhas de certificado SHALL impedir a navegação silenciosa e apresentar ao usuário o domínio afetado e uma ação segura para retornar ou tentar novamente.

#### Scenario: Certificado válido
- **WHEN** uma origem HTTPS apresenta uma cadeia válida para o domínio solicitado
- **THEN** a navegação prossegue sem aviso de certificado

#### Scenario: Certificado inválido
- **WHEN** uma origem HTTPS apresenta certificado expirado, autoassinado, revogado ou incompatível com o domínio
- **THEN** o conteúdo não é carregado como confiável e o navegador apresenta uma página de erro sem enviar credenciais à origem

#### Scenario: Handler tenta aprovar globalmente
- **WHEN** uma configuração de produção solicita ignorar erros de certificado para todas as origens
- **THEN** a aplicação rejeita a configuração e preserva a validação padrão

### Requirement: Isolamento de conteúdo web
Todo conteúdo remoto SHALL executar com sandbox e isolamento de contexto habilitados, sem integração Node.js, sem acesso direto a APIs Electron e com preload limitado à superfície mínima necessária ao navegador.

#### Scenario: Página remota tenta acessar Node.js
- **WHEN** uma página remota tenta acessar módulos Node.js ou objetos internos do Electron
- **THEN** esses objetos não estão disponíveis no contexto da página

#### Scenario: Nova aba ou popup
- **WHEN** conteúdo web abre uma nova aba, popup ou janela permitida
- **THEN** o novo conteúdo herda as mesmas fronteiras de sandbox, isolamento e integração mínima

#### Scenario: Renderer comprometido
- **WHEN** código executado no renderer tenta obter uma referência privilegiada não exposta pelo preload
- **THEN** a tentativa não concede acesso ao sistema de arquivos, processos, IPC arbitrário ou controle do navegador

### Requirement: Permissões vinculadas à origem e sessão
Toda verificação ou solicitação de permissão de conteúdo web SHALL derivar a origem e a partição do contexto confiável da navegação, aplicar deny-by-default a contextos inválidos e manter decisões de sites separadas de autorizações do agente.

#### Scenario: Origem declarada diverge do contexto
- **WHEN** uma solicitação apresenta origem diferente do documento ou frame efetivamente solicitante
- **THEN** o navegador usa o contexto confiável e nega a solicitação inconsistente

#### Scenario: Partição comum e privada
- **WHEN** a mesma origem solicita capacidade em partições comum e privada
- **THEN** as decisões e dados de uma partição não concedem acesso à outra

### Requirement: Isolamento de partições privadas
Partições privadas SHALL ser não persistentes, inacessíveis por janelas comuns e destruídas após o encerramento do último contexto que as utiliza, incluindo eventual host transitório limitado a downloads já iniciados. APIs privilegiadas MUST validar a partição antes de consultar ou alterar dados.

#### Scenario: Janela comum tenta consultar partição privada
- **WHEN** uma interface fora da sessão privada solicita dados ou decisões da partição privada
- **THEN** a operação é rejeitada e nenhum dado privado é retornado

#### Scenario: Ciclo de vida privado encerrado
- **WHEN** a última janela privada e qualquer host transitório de downloads terminam
- **THEN** referências privilegiadas à partição, permissões temporárias e metadados de downloads em memória são revogados

#### Scenario: Host transitório tenta ampliar escopo
- **WHEN** um host privado mantido para downloads recebe tentativa de nova navegação, nova permissão ou novo download
- **THEN** a tentativa é rejeitada e somente transferências já existentes podem alcançar estado terminal

### Requirement: Operações de privacidade com escopo validado
Comandos de consulta, revogação e limpeza SHALL aceitar somente origens canônicas, categorias enumeradas e partições autorizadas. O renderer MUST NOT fornecer caminhos de armazenamento, filtros arbitrários ou identificadores internos de sessão.

#### Scenario: Comando válido para origem atual
- **WHEN** a interface solicita operação permitida com origem canônica e categorias reconhecidas
- **THEN** o processo principal executa somente no escopo validado e retorna resultado por categoria

#### Scenario: Escopo malformado
- **WHEN** a interface envia origem inválida, categoria desconhecida ou partição não autorizada
- **THEN** a operação é rejeitada sem alterar dados de navegação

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
