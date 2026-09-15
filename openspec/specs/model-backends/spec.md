## Purpose

Define um contrato `ModelClient` coerente entre todos os backends de modelo (Ollama, Anthropic, Gemini, Embedded) e garante que o backend Embedded seja funcional ou removido da seleção de provider.

## Requirements

### Requirement: Contrato ModelClient uniforme
Todos os backends de modelo SHALL implementar formalmente a interface `ModelClient` (com `chat`, `generate`, `listModels` e `analyzeImage` quando aplicável), sem cast via `as unknown as ModelClient`. O contrato SHALL permitir consumo incremental de progresso quando o backend suportar streaming, sem obrigar backends sem streaming a simulá-lo.

#### Scenario: Backend implementa a interface
- **WHEN** um backend de modelo é registrado como provider
- **THEN** ele implementa `ModelClient` tipadamente e compila sem type assertion

#### Scenario: Backend sem suporte a visão
- **WHEN** um backend não suporta `analyzeImage` (ex.: Ollama, Embedded)
- **THEN** o pipeline de análise de página degrada para análise de texto, sem erro silencioso

#### Scenario: Backend com streaming
- **WHEN** o backend fornece eventos incrementais de geração
- **THEN** o runtime pode consumi-los como progresso e somente interpreta a resposta estruturada após o evento final

### Requirement: Backend Embedded funcional ou removido
O provider `embedded` SHALL executar ações reais via inferência in-process (`@node-llama-cpp`), OU ser removido da seleção de provider. Não pode retornar resposta hardcoded que simula sucesso.

#### Scenario: Embedded selecionado e funcional
- **WHEN** o usuário seleciona o provider `embedded`
- **THEN** o assistente gera respostas e executa ações reais via modelo in-process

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
