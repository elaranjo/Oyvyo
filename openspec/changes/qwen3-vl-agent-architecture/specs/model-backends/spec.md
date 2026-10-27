## MODIFIED Requirements

### Requirement: Backend Embedded funcional ou removido
O provider `embedded` SHALL executar ações reais via inferência in-process (`@node-llama-cpp`) utilizando o modelo multimodal `Qwen3-VL-2B-Instruct` em quantização `IQ4_XS` com seu projetor multimodal (`mmproj`). O backend Embedded SHALL suportar multimodalidade via `analyzeImage` e coordenadas de mira espacial. Quando configurado, SHALL carregar os pesos do modelo e o projetor de forma assíncrona, emitindo eventos de progresso de download e integridade. Não pode retornar resposta hardcoded que simula sucesso.

#### Scenario: Embedded selecionado e funcional
- **WHEN** o usuário seleciona o provider `embedded`
- **THEN** o assistente gera respostas e executa ações reais via modelo in-process Qwen3-VL 2B

#### Scenario: Download e inicialização de modelo multimodal
- **WHEN** o usuário inicializa o modelo de visão embutido pela primeira vez
- **THEN** o sistema gerencia o download de ambos os artefatos (GGUF base IQ4_XS e mmproj) emitindo progresso e persistindo os arquivos em cache local

#### Scenario: Embedded removido da seleção
- **WHEN** o backend Embedded não é implementado com inferência real
- **THEN** o provider `embedded` não aparece na seleção de modelo e não pode ser escolhido

## ADDED Requirements

### Requirement: Governança de contexto e ciclo de vida efêmero
O backend Embedded SHALL impor um limite estrito de janela de contexto de 2.048 tokens (`contextSize: 2048`) para conter o consumo de KV-Cache em hardware de 8 GB de RAM. O backend SHALL redefinir o histórico de conversação (`resetChatHistory`) ao término de cada intervenção visual e SHALL descarregar os pesos da memória (`unload`) após 60 segundos de inatividade contínua sem automação em andamento.

#### Scenario: Limite de contexto restrito
- **WHEN** uma sessão de inferência local é iniciada pelo backend Embedded
- **THEN** a alocação de KV-Cache é estritamente limitada a 2.048 tokens, preservando a memória do sistema

#### Scenario: Descarregamento por inatividade
- **WHEN** o agente conclui uma tarefa e nenhuma nova solicitação ocorre dentro de 60 segundos
- **THEN** o modelo embarcado é descarregado da RAM liberando recursos para o navegador
