# Prazo único da chamada de verificação visual — 4.4–4.6 parciais

## Problema e alteração

assessWithProviderVision aplicava timeoutMs apenas depois de resolveModelCapabilities, cuja descoberta podia consumir outros60s. O chamador podia esperar descoberta + avaliação/retry, apesar de configurar um único limite. O SDK agora contabiliza preparação síncrona, consulta/cache/probes e avaliação no mesmo deadline monotônico, a partir da entrada do método.

Um AbortController interno combina expiração e cancelamento do chamador com metadados fechados. Seu sinal acompanha descoberta e avaliação; o timeout nativo de descoberta recebe o orçamento configurado e o de avaliação recebe o tempo restante. O protocolo tem piso de1s; se restar menos, esse piso não estende o deadline do SDK, pois o sinal compartilhado continua abortando na data original. Guarda monotônica antes da descoberta, após a descoberta e após a resposta impede envio/aceitação tardios mesmo se o callback de timer ainda não rodou. Causa privada não entra no RPC/erro; timer/listener são removidos em finally. Falta de agent.request-cancellation.v1 é recusada antes de sondas/frame.

O prazo limita admissão/aceitação e solicita cancelamento, não preempção de event loop bloqueado, syscall ou confirmação universal de término físico. A reconciliação do RPC pode ultrapassar o deadline pelo prazo de controle existente. Não liberar confirmação de imagem nem witness quando o sinal/deadline venceu. Consentimento, identidade, pares/proveniência, limite de bytes, capacidade efetiva, retry nativo único e validação de conteúdo permanecem.

## Evidência

Vinte e um casos SDK (sete por Ollama/Anthropic/Gemini): preparação síncrona consumindo budget sem RPC, expiração na descoberta sem frame, budget restante na inferência, timer não executado com relógio já vencido, cancelamento do chamador/causa fechada/retorno tardio, limpeza após sucesso e produtor sem capacidade de cancelamento. Seis casos adicionais de runtime estendem a prova de resultado obsoleto a Anthropic/Gemini, abrangendo mudança de configuração, revogação e origem. A resposta de fixture deliberadamente ignora AbortSignal e mesmo assim não vira avaliação aceita.

verify_visual_call_deadline.cjs usa SDK/binário nativo/adaptador Ollama HTTP reais em loopback. O servidor é fixture e interpreta somente os PNGs sintéticos públicos de capacidade; não é modelo multimodal real. Expiração na descoberta: somente duas tentativas sintéticas (um retry), nenhum frame do chamador ou RPC de avaliação. Expiração depois de três provas válidas: duas tentativas do frame autorizado e prazo total aproximadamente o configurado, incluindo descoberta. Requests HTTP encerram após drain/ping; chamada posterior usa a mesma conexão/prova e retorna resultado de fixture; cancelamento explícito conserva erro fechado, fecha HTTP e permite ping. Shutdown exit0.

Primeira prova/script preservados; a final inclui também custo síncrono no deadline e limita espera do próprio harness pela recepção do frame. O teto do harness orçamento+2s é margem de controle, não baseline de desempenho. Não é integração HTTPS real com Anthropic/Gemini, UI/captura de usuário ou qualidade de raciocínio. Os três adaptadores compartilham a implementação SDK; teste de wire nativo aqui é Ollama.

## Limites e retomada

4.4–4.6 continuam abertas para a revisão integral dos payloads e matriz por adaptador; prova de API/fixture não substitui9.5 com provider multimodal real autorizado. Efeito/entrega, conteúdo malformado, imagens atuais, ACK perdido, I/O/recursos/lifecycle/main/UI/retomada e distribuição conservam seus critérios. Native/Rust e prompts/qualidade semântica não mudaram neste incremento.18/55,37 abertas,124 cenários/63 origens,10/40/13 e not-attested; planejamento/flags e evidências históricas preservados.
