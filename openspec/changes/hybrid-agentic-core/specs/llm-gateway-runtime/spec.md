## Purpose

Fornece uma interface unificada e desacoplada para roteamento de modelos de linguagem e visão, integrando modelos locais GGUF, Ollama e provedores em nuvem com suporte a triagem rápida System-1 via Laya.

## ADDED Requirements

### Requirement: Abstração uniforme de provedores de modelo
O sistema SHALL expor um contrato unificado de gateway (`LlmGateway`) para geração de texto, chat, visão multimodal e contagem de tokens, isolando o orquestrador do agente dos detalhes de protocolo de cada fornecedor.

#### Scenario: Roteamento transparente de requisições
- **WHEN** o agente solicita conclusão de texto ou análise multimodal
- **THEN** o gateway despacha a requisição para o provedor ativo configurado sem que o chamador precise conhecer a API específica do modelo

### Requirement: Suporte nativo a modelos locais embarcados
O sistema SHALL manter o suporte a modelos locais quantizados em formato GGUF e modelos de visão com projetores multimodais (mmproj), controlando o ciclo de vida de carregamento e descarregamento por inatividade.

#### Scenario: Descarregamento por inatividade
- **WHEN** o modelo local permanece ocioso pelo tempo limite configurado sem tarefas ativas ou chat aberto
- **THEN** os recursos de memória de trabalho e VRAM alocados para o modelo são liberados deterministamente

### Requirement: Integração do portão de decisão rápida System-1
O sistema SHALL rotear a intenção inicial do usuário através do portão de decisão System-1 (Laya) para classificar comandos entre conversação livre e automação do navegador antes de acionar agentes ou LLMs de maior custo.

#### Scenario: Roteamento direto para conversação
- **WHEN** a mensagem do usuário é classificada como conversação pura pelo portão System-1
- **THEN** a resposta é processada sem acionar a pilha de automação do navegador ou inspeção de DOM
