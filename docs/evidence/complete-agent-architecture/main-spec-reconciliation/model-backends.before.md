## Purpose

Define um contrato `ModelClient` coerente entre todos os backends de modelo (Ollama, Anthropic, Gemini, Embedded) e garante que o backend Embedded seja funcional ou removido da seleção de provider.

## Requirements

### Requirement: Contrato ModelClient uniforme
Todos os backends de modelo SHALL implementar formalmente a interface `ModelClient` (com `chat`, `generate`, `listModels` e `analyzeImage` quando aplicável), sem cast via `as unknown as ModelClient`. O contrato SHALL permitir consumo incremental de progresso quando o backend suportar streaming, sem obrigar backends sem streaming a simulá-lo. O backend Embedded SHALL suportar multimodalidade via `analyzeImage` quando um modelo de visão com projetor multimodal (`mmproj`) estiver configurado.

#### Scenario: Backend implementa a interface
- **WHEN** um backend de modelo é registrado como provider
- **THEN** ele implementa `ModelClient` tipadamente e compila sem type assertion

#### Scenario: Backend sem suporte a visão
- **WHEN** um backend não suporta `analyzeImage` (ex.: modelos de texto puro sem projetor multimodal)
- **THEN** o pipeline de análise de página degrada para análise de texto, sem erro silencioso

#### Scenario: Backend Embedded com visão multimodal
- **WHEN** o backend Embedded possui o modelo multimodal configurado (ex.: Qwen2-VL com `mmproj`)
- **THEN** `analyzeImage` processa a imagem do viewport e retorna a resposta textual/estruturada da análise visual

#### Scenario: Backend com streaming
- **WHEN** o backend fornece eventos incrementais de geração
- **THEN** o runtime pode consumi-los como progresso e somente interpreta a resposta estruturada após o evento final

### Requirement: Backend Embedded funcional ou removido
O provider `embedded` SHALL executar ações reais via inferência in-process (`@node-llama-cpp`), OU ser removido da seleção de provider. Não pode retornar resposta hardcoded que simula sucesso. Quando configurado para visão, SHALL carregar os pesos do modelo e o projetor multimodal (`mmproj`) de forma assíncrona com progresso de download e inicialização.

#### Scenario: Embedded selecionado e funcional
- **WHEN** o usuário seleciona o provider `embedded`
- **THEN** o assistente gera respostas e executa ações reais via modelo in-process

#### Scenario: Download e inicialização de modelo multimodal
- **WHEN** o usuário inicializa o modelo de visão embutido pela primeira vez
- **THEN** o sistema gerencia o download de ambos os artefatos (GGUF base e mmproj) emitindo progresso e persistindo os arquivos em cache local

#### Scenario: Embedded removido da seleção
- **WHEN** o backend Embedded não é implementado com inferência real
- **THEN** o provider `embedded` não aparece na seleção de modelo e não pode ser escolhido

### Requirement: Tipagem forte no pipeline de chat
`runAssistantInteraction` SHALL tipar o cliente de modelo como `ModelClient`, não como `any`, e SHALL preservar erros de transporte, parsing ou limite como estados explícitos do loop.

#### Scenario: Cliente tipado
- **WHEN** `runAssistantInteraction` é chamado
- **THEN** o cliente de modelo é passado como `ModelClient` tipado, sem duck-typing via `any`

#### Scenario: Erro de provider
- **WHEN** o provider falha antes de produzir uma resposta final
- **THEN** o runtime emite erro de provider, não executa comandos parciais e retorna falha explícita
