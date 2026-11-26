# Notas de capacidade de provider — investigação para 4.1/2.2

Consulta às fontes primárias em 2026-10-29, sem chamada de inferência externa ou envio de dados do usuário.

O endpoint Ollama `POST /api/show` declara capacidades como `completion`, `thinking` e `vision`. Isso fornece metadados específicos do modelo/endpoint, mas não comprova sozinho raciocínio visual adequado à verificação de efeito. [Referência oficial do endpoint](https://docs.ollama.com/api-reference/show-model-details).

O contrato oficial `ShowResponse` também contém `remote_model` e `remote_host` opcionais. O protocolo permite acrescentar capacidades na criação de modelos. Assim, a distinção entre capacidade declarada e comprovada precisa permanecer explícita; a ausência de indicação remota não deve ser tomada como atestado independente de processamento local. Esta última conclusão é uma inferência de segurança a partir do contrato, não uma garantia dada pela API. [Tipos oficiais do Ollama](https://github.com/ollama/ollama/blob/main/api/types.go).

A documentação diferencia uso de cloud pelo app/CLI e diretamente pela API. O nome do provider e a conexão a um endereço loopback, isoladamente, não bastam para determinar onde o modelo será executado. [Documentação oficial de cloud](https://docs.ollama.com/cloud).

Essas fontes fundamentam os critérios de 4.1/2.2. A implementação correspondente está descrita em `model-capability-and-egress-contract.md`: usa sondas sintéticas verificadas para capacidade básica, identidade temporal por endpoint/modelo/perfil/revisão e autorização no sink Rust. Metadados de `/api/show` não são usados como prova autossuficiente de raciocínio visual ou processamento local. ShowUI permanece grounding; Qwen continua raciocínio textual; metadado de imagem não deve silenciosamente promovê-los a avaliadores de pixels.
