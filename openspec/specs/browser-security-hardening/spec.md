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
