# Contrato de capacidade efetiva e saída de imagens

## Descoberta e papéis

O protocolo privado v2 anuncia `models.effective-capabilities.v1` e `providers.image-egress.v2`. `provider_model_capabilities` recebe provider, endpoint opcional, modelo, perfil, snapshot de exposição e prazo (1–90 s). Retorna papéis, disponibilidade, transporte, localização de processamento comprovada/não comprovada, identidade do endpoint/modelo, tipo de evidência, validade e prova opaca quando aplicável.

| Origem | Evidência | Papéis registrados |
| --- | --- | --- |
| Qwen embarcado | catálogo fixado e processo nativo carregado | raciocínio textual; sem entrada de imagem |
| ShowUI embarcado | catálogo fixado e processo nativo carregado | entrada de imagem e grounding; sem avaliação geral de pixels |
| Laya embarcado | serviço e bundle fixados | triagem estruturada; sem avaliação de imagens |
| Provider externo | três sondas visuais sintéticas com respostas verificadas | entrada de imagem e raciocínio visual básico quando todas passam |

Uma consulta de papel embarcado não carrega modelo nem baixa artefato. A disponibilidade é consultada no ciclo de vida do worker. A descoberta externa usa o modelo exato configurado; não escolhe substituto pelo nome, tamanho ou provider.

Cada sonda gera dois PNGs originais de quatro retângulos separados em cores aleatórias e exige cor à esquerda antes/depois, contagem de azuis depois, comparação de mudança e nonce correlacionado. Uma sonda mantém os frames iguais. Respostas só com coordenadas, texto sem o contrato ou palpites incorretos não recebem prova. Os PNGs são gerados em um tipo privado sem parâmetro de imagem do usuário; somente esse tipo pode usar o transporte de sondagem.

A prova estabelece esta capacidade básica de entrada/raciocínio, dentro da validade declarada. Ela não qualifica precisão em páginas reais ou sucesso da tarefa; 9.5 continua obrigatório. A identidade liga a evidência ao provider/endpoint/modelo solicitado, sem atestar criptograficamente pesos internos de serviços remotos.

## Autorização e localização

Qwen/ShowUI/Laya controlados pelo runtime nativo são processamento local. APIs Anthropic/Gemini são remotas. Um endpoint Ollama é processamento **não comprovado**, incluindo loopback: endereço local não atesta que o serviço deixou de encaminhar o modelo à nuvem. Todo processamento remoto/não comprovado exige consentimento explícito por perfil antes das sondas e antes dos frames da tarefa. Seleção de provider, API key e nome do modelo não concedem esse consentimento.

A classificação e o transporte usam o destino real: endpoint Ollama configurado (inclusive prefixo de API), hosts fixos dos demais adaptadores. Override de host para adaptadores que não o implementam é rejeitado. URL com credenciais, query, fragmento ou controle é rejeitada nesta fronteira. O transporte de imagens não segue redirects.

`ImageTransferAuthorization` é validado no sink Rust antes da criação do corpo e a cada tentativa. Confere perfil, revisão e grant. A prova de capacidade, criada exclusivamente no servidor, também é validada no sink. Uma resposta com grant e prova ausente/inventada não entra no transporte. A preferência corrente pertence ao main process. Mudanças globais de provider, endpoint, papel/modelo, roteamento embarcado ou credencial rotacionam sincronamente as revisões em todos os perfis/partições, antes de persistência e reinício. Isso cancela avaliações antigas sem alterar o consentimento salvo. O runtime revalida também perfil/aba/origem e a observação antes do envio, durante a espera e ao aceitar a resposta; um resultado incompatível não pode confirmar efeito ou entrega. Uma nova observação compatível pode ser avaliada novamente, sem reaproveitar o frame antigo.

## Identidade, cache e temporalidade

A identidade externa é SHA-256 de `provider + NUL + endpoint canônico + NUL + model`. O cliente confere provider/modelo/fingerprint/perfil/revisão, tipos, papéis e janela temporal antes de aceitar uma resposta. A prova dura 120 s (também limitada por relógio monotônico no servidor), é vinculada ao perfil/revisão/destino/modelo e é conferida de novo a cada tentativa de envio. Cada registry/cache tem limite de 64 registros; conserva metadados, sem frames nem contexto da página. Resultados negativos usam uma janela curta de 5 s. Restart/stop/erro do sidecar limpa o cache do cliente. Revisão, modelo ou destino diferente não reutiliza a prova.

A descoberta realiza até três inferências sintéticas no modelo selecionado e tem prazo global limitado. Ela começa quando a verificação precisa de pixels; uma tarefa de texto com modelo frio não executa sondas para especular sobre um frame anterior. Captura pré-ação usa apenas capacidade já comprovada em cache. No primeiro pedido visual sem prova prévia pode faltar o frame anterior: essa ausência é declarada, e comparação indispensável não pode ser inventada. Depois da descoberta, frames atuais são capturados/revalidados sob as proteções de geração, escopo, política e intervenção existentes.

O orçamento padrão de descoberta é 60 s, com divisão entre as três sondas e cancelamento em voo. `AbortSignal` percorre Cancel no protocolo e flag atômica do reader até a future HTTP cancelável; não produz prova após cancelamento nem prossegue para novos envios. Bytes já enviados não são tratados como retratáveis.

## Minimização e diagnóstico

O sink aceita do chamador até quatro mensagens system/user, 16 KiB de texto de avaliação e no máximo 5 MiB para texto e par de imagens em base64. Após essa validação, o adaptador acrescenta uma mensagem fixa system do host com a fronteira de autoridade; ela não contém dados da tarefa e não concede consentimento. O protocolo também limita schema e proveniência. O runtime envia objetivo/expectativa e observações compactas, com histórico limitado, em vez de um arquivo de conversa. Sondas contêm exclusivamente suas imagens sintéticas, pergunta e nonce. Credenciais permanecem no adaptador, fora do envelope/prompt/artefatos; a migração dos demais pontos de exposição de credenciais e URLs faz parte de 2.6.

A trilha sanitizada registra tipo de evidência, disponibilidade, provider/modelo e classe de processamento. Não registra prova opaca ou endpoint bruto. Segredos em conteúdo observado e guardas completos de finalidade/destino continuam em 2.6; bounds de contexto não substituem essas proteções.

## Evidência desta implementação

Testes Rust verificam três respostas corretas sobre pixels recebidos em servidor HTTP de fixture, modelo limitado a coordenadas, perfil/revisão/destino/modelo divergentes, validade expirada, ausência de grant/prova, cancelamento e bounds. Testes do cliente rejeitam respostas incompatíveis antes de serializar um frame privado; o runtime não captura frame de avaliação sem papel adequado e preserva o caminho textual sem sondas desnecessárias.

O smoke Chromium/Rust usa decoder PNG nativo e servidor de fixture que calcula respostas a partir dos pixels recebidos; valida três sondas antes dos frames da tarefa, reutilização da prova, papéis locais e ausência de qualquer imagem quando o consentimento é falso. Isso prova contrato/transporte/integração. Nenhum provider remoto real foi qualificado por esses fixtures; a avaliação real permanece em 9.5.
