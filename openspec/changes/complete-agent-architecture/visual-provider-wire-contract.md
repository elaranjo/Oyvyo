# Requisições visuais preparadas no wire — 4.4–4.6 parciais

## Alteração

providers.rs separa construção/envio de RequestBuilder da execução do Request já preparado, conservando a mesma implementação assíncrona cancelável, sem redirects, com limite1MiB e erros fechados. As factories visuais Ollama/Anthropic expõem somente helpers internos usados pelo caminho de produção; Gemini reutiliza gemini_request. A extração de texto visual foi centralizada por formato, sem aceitar conteúdo vazio ou não textual e sem alterar o parsing de decisões no runtime.

Não há nova URL configurável para os provedores fixos: Anthropic continua em https://api.anthropic.com/v1/messages e Gemini em https://generativelanguage.googleapis.com/v1beta/models/<modelo codificado>:generateContent. As chaves continuam selecionadas pelo ambiente privado/scope existente, fora do RPC; Gemini no header, não na query. Ollama conserva endpoint configurado, verificação de origem da credencial e regra de chave obrigatória para Cloud.

## Matriz controlada

O teste monta os requests pelas mesmas factories/body builders, confere os destinos oficiais/rotas/headers e só então troca a URL do Request privado para um servidor de fixture loopback. Essa troca existe apenas dentro de #[cfg(test)]; não foi incluída no protocolo, nas preferências ou em variável de ambiente.

33 variantes de rede,11 por provider: sucesso, texto vazio, HTTP JSON inválido,401,404,503,302, corpo excessivo, headers lentos, cancelamento em voo e corpo truncado. O servidor efetivamente recebe headers e JSON e confere política system separada, histórico textual, objetivo/expectativa, geração/revisão, schema nativo e ordem BEFORE/AFTER somente na mensagem atual. Antes/depois são marcadores base64 públicos distintos; o teste não afirma que esses marcadores são PNGs reais nem que um modelo os interpreta.

O sender recusa redirect e o listener de destino confirma ausência de conexão, inclusive com headers de autenticação de fixture. Status503 conserva classificação transitória;401/404/parsing não são aprovados por transporte. A repetição máxima continua no laço nativo compartilhado de duas tentativas, já exercitado pelo teste de endpoint Ollama; a matriz preparada não simula um novo retry por provider. Há ainda três negativas pré-cancelamento sem conexão e21 formas não textuais/vazias/ausentes que não viram resposta válida nem falha transitória. São variantes dentro de três testes novos, não57 testes nem aceitação de modelo.

Quatro novos casos de runtime estendem a Anthropic/Gemini os testes de saída de avaliação malformada: duas falhas limitadas mantêm incerteza/fallback fundamentado, e uma reparação reutiliza o frame original/orçamento. O conteúdo parcial não vira comando/efeito aceito. Modelo/sidecar/browser são fixtures nesse teste; política e validação do runtime são reais. O teste confirma que o provider escolhido atravessa a chamada.

O probe SDK/binário/adaptador Ollama HTTP de deadline foi reexecutado com o binário recompilado:3 sondas sintéticas quando aplicáveis, nenhuma imagem do chamador após descoberta vencida, orçamento global, tentativas encerradas após drain/ping, chamada posterior/caller abort e shutdown exit0. Servidor fixture, sem modelo multimodal real. O roundtrip nativo também é de protocolo/planner de fixture.

## Limites e fechamento

Essa matriz comprova serialização, transporte preparado e extração de resposta, com contexto recebido pelo servidor. A URL foi reescrita apenas no teste: não é uma chamada HTTPS real ao provedor, nem prova do bootstrap completo de credenciais/descoberta de capacidades/protocolo nativo para Anthropic/Gemini. Políticas de egress, prova de capacidade e correlação/obsolescência têm contratos/testes próprios; não são substituídas pelo wire. O salto até inferência externa real/qualidade/pixels/UI permanece em9.5 e nos demais gates.

4.4–4.6 continuam abertas até a revisão integral e comprovação do encadeamento aplicável, sem usar o wire preparado como atalho para o produto completo.18/55,37 abertas,124 cenários/63 origens,10/40/13 e not-attested. Modelo/prompt/planejamento/flags preservados; relatórios históricos continuam nos seus candidatos.
