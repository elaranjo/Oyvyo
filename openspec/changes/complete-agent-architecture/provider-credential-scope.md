# Escopo de credenciais no transporte — incremento de 2.6

O main process entrega chaves ao ambiente privado do sidecar por `providerCredentialEnvironment`, sem incluí-las em mensagens de raciocínio. Uma chave Ollama explicitamente configurada é vinculada à origem do endpoint selecionado (scheme, host, porta). Uma chave ambiente `OLLAMA_API_KEY` fica vinculada a `https://ollama.com`; configurar loopback ou outro servidor não autoriza encaminhá-la para esse destino. Escopo inválido não autoriza header de credencial.

O transporte Rust confere o escopo antes de anexar Authorization em listagem, texto e imagem. Diferença de esquema, host, porta, host parecido ou URL com userinfo impede envio da chave. O escopo integra o fingerprint de reconfiguração do main: atualizações de endpoint/credencial chegam juntas ao processo privado quando ele pode reiniciar. Requisições de uma configuração incompatível não reutilizam a credencial do processo anterior. A invalidação imediata das avaliações está documentada no contrato de egress e em 2.3.

Os clientes HTTP de texto/listagem, assim como o transporte visual existente, não seguem redirects. Isso evita transferir contexto ou credencial a um destino diferente do selecionado. A chave Gemini agora é enviada em `x-goog-api-key` nos caminhos textual e visual, sem query string. Esse header é o mecanismo REST documentado pela [Google](https://ai.google.dev/gemini-api/docs/api-key), consultado em 2026-10-30. Os hosts Anthropic/Gemini continuam fixos nos adaptadores.

Testes capturam um pedido Ollama autenticado no destino vinculado; verificam origens divergentes, ausência de Authorization em outro endpoint, redirect 307 sem conexão ao destino e chave Gemini somente no header. As fixtures usam chaves sintéticas e servidores locais. Não houve uso nem teste de credencial externa real.

Este incremento não conclui 2.6. Ainda faltam guardas gerais de finalidade/destino em navegação, formulário, clipboard, arquivo e compartilhamento e minimização uniforme de segredos observados, logs, memória e artefatos. Escopo de credencial não equivale a consentimento para screenshots nem a autorização para transmitir conteúdo da página.
