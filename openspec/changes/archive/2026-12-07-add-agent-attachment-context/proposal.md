## Why

Hoje, quem tem os dados de uma tarefa em um arquivo precisa transcrevê-los para o chat do Oyvyo. O agente precisa conseguir consultar esse material e explicar, antes do envio, quais partes o modelo selecionado consegue interpretar.

## What Changes

- Permitir selecionar e remover vários arquivos no compositor e consultá-los em perguntas e tarefas na mesma conversa.
- Aceitar texto simples, PDFs e imagens. Mostrar por arquivo se o modelo receberá texto, pixels ou, quando comprovadamente disponível, um documento nativo. Identificar páginas e elementos que a rota escolhida não cobre.
- Usar a mesma fonte em respostas e ações. Por exemplo, localizar no PDF o número de inscrição, preencher o controle observado no site e verificar o valor preenchido.
- Vincular o uso dos dados aos arquivos escolhidos, ao modelo, ao destino e à finalidade. Explicar incompatibilidades e preservar a escolha de provedor do usuário.

## Capabilities

### New Capabilities

- `agent-attachment-context` cobre seleção, preparação, disponibilidade na conversa, proveniência e uso dos anexos em respostas e tarefas.

### Modified Capabilities

- `model-backends` passa a resolver e expor compatibilidade por representação de cada anexo para a configuração efetiva do modelo.

## Impact

A mudança envolve o compositor React, a ponte preload/IPC, a preparação de contexto do chat em Electron, o leitor local de PDF, os contratos com o sidecar Rust e os adaptadores de provedor. O preenchimento usa o executor do navegador, sua política de autorização e sua verificação de efeitos. Mensagens de texto existentes continuam válidas.
