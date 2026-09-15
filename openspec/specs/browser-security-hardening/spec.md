# browser-security-hardening Specification

## Purpose
Restaura o modelo de isolamento de segurança do Chromium, restringe portas de controle de automação e unifica os canais de IPC do Electron eliminando servidores TCP abertos desnecessários.

## Requirements

### Requirement: Restauração da Política de Mesma Origem (SOP)
A aplicação SHALL executar o Chromium sem a flag `--disable-web-security`, garantindo isolamento total de cookies, sessões e local storage entre diferentes domínios abertos nas abas.

#### Scenario: Execução em ambiente seguro
- **WHEN** a aplicação inicializa suas janelas e abas
- **THEN** nenhuma flag desabilitando CORS ou a política de mesma origem é passada aos argumentos do processo do Chromium

### Requirement: Isolamento e autenticação do Remote Debugging Port
A porta de depuração do CDP SHALL ser vinculada exclusivamente a uma porta estrita de localhost, e qualquer acesso externo não autorizado ao endpoint de controle de automação deve ser mitigado.

#### Scenario: Proteção do endpoint CDP
- **WHEN** o Chromium expõe o endpoint de remote debugging
- **THEN** o endpoint aceita conexões estritamente do processo Electron gerenciado localmente

### Requirement: Unificação do canal de chat e agente via Electron IPC
A comunicação entre o painel de chat da interface de usuário e o pipeline do agente SHALL utilizar exclusivamente canais de IPC autenticados e isolados do Electron (`contextBridge` e `ipcRenderer`), eliminando o servidor WebSocket local na porta 9424 para interações internas da aplicação.

#### Scenario: Envio de mensagem e recebimento de streaming via IPC
- **WHEN** o usuário envia uma mensagem de chat ou comando de controle na UI
- **THEN** a mensagem trafega por `electronBrowser.sendChatMessage` ou equivalente via IPC nativo sem necessidade de socket TCP local
